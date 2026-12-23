import { randomUUID as uuidv4 } from 'crypto';
import { AuditAction } from '@prisma/client';
import { authRepository } from './auth.repository';
import {
  generateAccessToken,
  generatePasswordResetToken,
  generateRefreshToken,
  verifyPasswordResetToken,
  verifyRefreshToken,
  getTokenExpiry,
} from '../../common/utils/jwt';
import { hashPassword, comparePassword } from '../../common/utils/password';
import {
  UnauthorizedError,
  BadRequestError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
} from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import {
  LoginInput,
  RegisterInput,
  SignupInput,
  SignupOtpSendInput,
  SignupOtpVerifyInput,
  AuthResponse,
  TokenResponse,
  ChangePasswordInput,
} from './auth.types';
import { prisma } from '../../config/database';
import { config } from '../../config';
import { logger } from '../../common/utils/logger';
import { getModulesForPermissions } from '../../common/constants/modules';
import { onboardingService } from '../tenants/onboarding.service';
import { settingsManager } from '../settings/settings.manager';
import {
  getFullAccessDefinition,
  getPlanDefinition,
  isSignupPlan,
  normalizeSignupPlan,
} from './signup-access';
import { signupOtpService } from './signup-otp.service';
import { authManager } from './auth.manager';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { auditService } from '../audit/audit.service';
import { AuthLocation, authLocationAuditValues } from './auth-location';

export class AuthService {
  async sendSignupOtp(input: SignupOtpSendInput): Promise<{
    channel: 'email';
    expiresIn: number;
    destination: string;
    debugCode?: string;
  }> {
    const existingUser = await authRepository.findUserByEmail(input.email.toLowerCase());

    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        ErrorCodes.USER_ALREADY_EXISTS
      );
    }

    return signupOtpService.sendOtp(input);
  }

  async verifySignupOtp(input: SignupOtpVerifyInput): Promise<{
    verified: true;
    expiresIn: number;
  }> {
    return signupOtpService.verifyOtp(input);
  }

  /**
   * Login user with email and password
   */
  async login(
    input: LoginInput,
    metadata: { userAgent?: string; ipAddress?: string; location?: AuthLocation }
  ): Promise<AuthResponse> {
    const user = await authRepository.findUserByEmail(input.email.toLowerCase());

    if (!user) {
      throw new UnauthorizedError(
        'Invalid email or password',
        ErrorCodes.AUTH_INVALID_CREDENTIALS
      );
    }

    // Check user status
    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedError(
        'Your account has been suspended',
        ErrorCodes.AUTH_USER_SUSPENDED
      );
    }

    if (user.status === 'INACTIVE') {
      throw new UnauthorizedError(
        'Your account is inactive',
        ErrorCodes.AUTH_USER_INACTIVE
      );
    }

    if (user.status === 'PENDING_VERIFICATION' && !user.emailVerified) {
      throw new UnauthorizedError(
        'Please verify your email before logging in',
        ErrorCodes.AUTH_USER_NOT_VERIFIED
      );
    }

    // Verify password
    const isPasswordValid = await comparePassword(input.password, user.passwordHash);

    if (!isPasswordValid) {
      throw new UnauthorizedError(
        'Invalid email or password',
        ErrorCodes.AUTH_INVALID_CREDENTIALS
      );
    }

    // Prefer the user's primary workspace when they belong to multiple tenants.
    // The repository already limits this collection to active memberships.
    const employee = user.employees.find((membership) => membership.tenantId === user.tenantId)
      || user.employees[0];

    if (!employee) {
      throw new UnauthorizedError(
        'You are not associated with any organization',
        ErrorCodes.TENANT_ACCESS_DENIED
      );
    }

    this.assertTenantCanAuthenticate(employee.tenant.status);

    await settingsManager.assertIpAllowed(employee.tenantId, metadata.ipAddress);

    // Generate tokens (tenantId + role from DB, not frontend)
    const tokens = await this.generateTokens(
      user.id,
      user.email,
      employee.tenantId,
      employee.id,
      employee.role.name,
      metadata
    );

    // Get permissions
    const permissions = employee.role.permissions.map(
      (rp) => rp.permission.code
    );

    // Get sidebar modules based on permissions
    const sidebarModules = getModulesForPermissions(permissions);

    // Update last login
    await authRepository.updateUser(user.id, {
      lastLoginAt: new Date(),
    });

    logger.info(`User logged in: ${user.email}`, { userId: user.id, tenantId: employee.tenantId });
    await auditService.log({
      action: AuditAction.LOGIN,
      module: 'auth',
      description: 'Signed in',
      entityType: 'Session',
      entityId: verifyRefreshToken(tokens.refreshToken).sessionId,
      userId: user.id,
      tenantId: employee.tenantId,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      newValues: authLocationAuditValues(metadata.location),
    });

    return this.buildAuthResponse({
      user,
      employee,
      tokens,
      permissions,
      sidebarModules,
    });
  }

  /**
   * Register a new user and optionally create a new tenant
   */
  async register(input: RegisterInput): Promise<AuthResponse> {
    const existingUser = await authRepository.findUserByEmail(input.email.toLowerCase());

    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        ErrorCodes.USER_ALREADY_EXISTS
      );
    }

    // Same rule as /auth/signup: the email must have passed the emailed signup code first
    // (POST /auth/signup/otp/send then /auth/signup/otp/verify). Without this, anyone could
    // create a verified account and workspace for an email address they don't own.
    signupOtpService.assertVerified(input.email);

    // Hash password
    const passwordHash = await hashPassword(input.password);

    // Create user and tenant in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create user
      const user = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          status: 'ACTIVE',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
      });

      // Create tenant
      const tenantName = input.tenantName || `${input.firstName}'s Organization`;
      const tenantSlug = input.tenantSlug || this.generateSlug(tenantName);

      const tenant = await tx.tenant.create({
        data: {
          name: tenantName,
          slug: tenantSlug,
          status: 'TRIAL',
        },
      });

      // ── ONBOARDING: seed roles, permissions, lead sources, tags, settings ──
      const onboarding = await onboardingService.seedTenant(tx, tenant.id);

      // Create employee record linked to Owner role
      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          tenantId: tenant.id,
          roleId: onboarding.roles.owner,
          isActive: true,
        },
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
          tenant: {
            include: {
              subscription: true,
            },
          },
        },
      });

      // Update user with tenant reference
      await tx.user.update({
        where: { id: user.id },
        data: { tenantId: tenant.id },
      });

      // Create user preferences
      await tx.userPreferences.create({
        data: {
          userId: user.id,
        },
      });

      return { user, employee, tenant };
    });

    signupOtpService.consumeVerification(input.email);

    // Generate tokens (tenantId + role from DB)
    const tokens = await this.generateTokens(
      result.user.id,
      result.user.email,
      result.tenant.id,
      result.employee.id,
      result.employee.role.name,
      {}
    );

    // Get permissions
    const permissions = result.employee.role.permissions.map(
      (rp) => rp.permission.code
    );

    // Get sidebar modules
    const sidebarModules = getModulesForPermissions(permissions);

    logger.info(`New user registered: ${result.user.email}`, {
      userId: result.user.id,
      tenantId: result.tenant.id
    });

    return this.buildAuthResponse({
      user: result.user,
      employee: result.employee,
      tokens,
      permissions,
      sidebarModules,
    });
  }

  async signup(input: SignupInput): Promise<AuthResponse> {
    const email = input.email.toLowerCase();
    const phone = input.phone.trim();
    const plan = normalizeSignupPlan(input.plan);
    const planDefinition = getPlanDefinition(plan);

    const existingUser = await authRepository.findUserByEmail(email);

    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        ErrorCodes.USER_ALREADY_EXISTS
      );
    }

    signupOtpService.assertVerified(email);

    const { firstName, lastName } = this.splitFullName(input.name);
    const passwordHash = await hashPassword(input.password);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName,
          lastName,
          phone,
          status: 'ACTIVE',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
      });

      const tenant = await tx.tenant.create({
        data: {
          name: input.companyName.trim(),
          slug: this.generateSlug(input.companyName),
          status: 'TRIAL',
          subscriptionTier: plan,
        },
      });

      const onboarding = await onboardingService.seedTenant(tx, tenant.id, {
        enabledModules: planDefinition.enabledModules,
        settingsOverrides: {
          plan,
          companyType: input.companyType,
          country: input.country.trim(),
          phone,
          uiFeatures: planDefinition.uiFeatures,
          crmFeatures: planDefinition.crmFeatures,
        },
      });

      await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          planType: plan.toUpperCase(),
          billingCycle: 'MONTHLY',
          status: 'TRIAL',
          nextBillingDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      });

      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          tenantId: tenant.id,
          roleId: onboarding.roles.admin,
          isActive: true,
        },
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
          tenant: {
            include: {
              subscription: true,
            },
          },
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { tenantId: tenant.id },
      });

      await tx.userPreferences.create({
        data: {
          userId: user.id,
        },
      });

      return { user, employee };
    });

    signupOtpService.consumeVerification(email);

    const tokens = await this.generateTokens(
      result.user.id,
      result.user.email,
      result.employee.tenantId,
      result.employee.id,
      result.employee.role.name,
      {}
    );

    const permissions = result.employee.role.permissions.map(
      (rp) => rp.permission.code
    );
    const sidebarModules = getModulesForPermissions(permissions);

    logger.info(`New signup completed: ${result.user.email}`, {
      userId: result.user.id,
      tenantId: result.employee.tenantId,
      plan,
    });

    return this.buildAuthResponse({
      user: result.user,
      employee: result.employee,
      tokens,
      permissions,
      sidebarModules,
    });
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshToken(
    refreshToken: string,
    metadata: { userAgent?: string; ipAddress?: string }
  ): Promise<TokenResponse> {
    const storedToken = await authRepository.findRefreshToken(refreshToken);

    if (!storedToken) {
      throw new UnauthorizedError(
        'Invalid refresh token',
        ErrorCodes.AUTH_REFRESH_TOKEN_INVALID
      );
    }

    // Check if token is revoked
    if (storedToken.revokedAt) {
      await authRepository.revokeAllUserRefreshTokens(storedToken.userId);

      logger.warn('Refresh token reuse detected', {
        userId: storedToken.userId,
        tokenId: storedToken.id,
      });

      throw new UnauthorizedError(
        'Invalid refresh token',
        ErrorCodes.AUTH_REFRESH_TOKEN_INVALID
      );
    }

    // Check if token is expired
    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedError(
        'Refresh token has expired',
        ErrorCodes.AUTH_REFRESH_TOKEN_EXPIRED
      );
    }

    // Verify the JWT and bind it to the exact stored session and tenant.
    let decoded: ReturnType<typeof verifyRefreshToken>;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (error) {
      throw new UnauthorizedError(
        'Invalid refresh token',
        ErrorCodes.AUTH_REFRESH_TOKEN_INVALID
      );
    }

    const user = storedToken.user;
    if (
      decoded.type !== 'refresh'
      || decoded.userId !== storedToken.userId
      || decoded.sessionId !== storedToken.id
      || !decoded.tenantId
    ) {
      throw new UnauthorizedError(
        'Invalid refresh token',
        ErrorCodes.AUTH_REFRESH_TOKEN_INVALID
      );
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedError(
        'Your account is inactive or suspended',
        ErrorCodes.AUTH_USER_INACTIVE
      );
    }

    const employee = user.employees.find((membership) => (
      membership.tenantId === decoded.tenantId
      && (!decoded.employeeId || membership.id === decoded.employeeId)
    ));

    if (!employee) {
      throw new UnauthorizedError(
        'Your access to this organization has been revoked',
        ErrorCodes.TENANT_ACCESS_DENIED
      );
    }
    if (!employee.isActive) {
      throw new UnauthorizedError(
        'Your access to this organization is inactive',
        ErrorCodes.TENANT_ACCESS_DENIED
      );
    }

    this.assertTenantCanAuthenticate(employee.tenant.status);
    await settingsManager.assertIpAllowed(employee.tenantId, metadata.ipAddress);

    // Generate new tokens (token rotation — tenantId + role from DB)
    const newTokens = await this.generateTokens(
      user.id,
      user.email,
      employee.tenantId,
      employee.id,
      employee.role?.name || '',
      metadata
    );

    // Revoke old refresh token
    await authRepository.revokeRefreshToken(refreshToken, newTokens.refreshToken);

    return newTokens;
  }

  /**
   * Logout user by revoking refresh token
   */
  async logout(refreshToken: string, metadata: { userAgent?: string; ipAddress?: string; location?: AuthLocation } = {}): Promise<void> {
    const storedToken = await authRepository.findRefreshToken(refreshToken);

    if (storedToken && !storedToken.revokedAt) {
      let decoded: ReturnType<typeof verifyRefreshToken> | null = null;
      try { decoded = verifyRefreshToken(refreshToken); } catch { /* Expired tokens can still be revoked. */ }
      await authRepository.revokeRefreshToken(refreshToken);
      if (decoded?.tenantId && decoded.userId === storedToken.userId && decoded.sessionId === storedToken.id) {
        await auditService.log({
          action: AuditAction.LOGOUT,
          module: 'auth',
          description: 'Signed out',
          entityType: 'Session',
          entityId: storedToken.id,
          userId: storedToken.userId,
          tenantId: decoded.tenantId,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          newValues: authLocationAuditValues(metadata.location),
        });
      }
      logger.info('User logged out', { userId: storedToken.userId });
    }
  }

  /**
   * Logout from all devices
   */
  async logoutAll(userId: string, tenantId: string, metadata: { userAgent?: string; ipAddress?: string; location?: AuthLocation } = {}): Promise<void> {
    await authRepository.revokeAllUserRefreshTokens(userId);
    await auditService.log({
      action: AuditAction.LOGOUT,
      module: 'auth',
      description: 'Signed out from all devices',
      userId,
      tenantId,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      newValues: authLocationAuditValues(metadata.location),
    });
    logger.info('User logged out from all devices', { userId });
  }

  /**
   * Change password
   */
  async changePassword(
    userId: string,
    input: ChangePasswordInput
  ): Promise<void> {
    const user = await authRepository.findUserById(userId);

    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.USER_NOT_FOUND);
    }

    // Verify current password
    const isPasswordValid = await comparePassword(
      input.currentPassword,
      user.passwordHash
    );

    if (!isPasswordValid) {
      throw new BadRequestError(
        'Current password is incorrect',
        ErrorCodes.AUTH_INVALID_CREDENTIALS
      );
    }

    // Hash new password
    const newPasswordHash = await hashPassword(input.newPassword);

    // Update password and revoke all refresh tokens
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          passwordHash: newPasswordHash,
          passwordChangedAt: new Date(),
        },
      }),
      prisma.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      }),
    ]);

    logger.info(`Password changed for user: ${user.email}`, { userId });
  }

  /**
   * Get current user profile with permissions and sidebar modules
   */
  async getProfile(userId: string, tenantId: string): Promise<any> {
    const employee = await authRepository.findEmployeeWithPermissions(userId, tenantId);

    if (!employee) {
      throw new NotFoundError('Employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
    }

    const user = await authRepository.findUserById(userId);

    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.USER_NOT_FOUND);
    }

    const permissions = employee.role.permissions.map(
      (rp) => rp.permission.code
    );

    const sidebarModules = getModulesForPermissions(permissions);

    // Build allowedModules from permissions (unique module names)
    const allowedModules = [...new Set(
      employee.role.permissions.map((rp) => rp.permission.module)
    )];

    // Load data-level access
    const roleName = employee.role.name;
    const dataAccess: { hasFullAccess: boolean; clientIds: string[]; projectIds: string[] } = {
      hasFullAccess: employee.role.isSystemRole && (roleName === 'Owner' || roleName === 'Admin'),
      clientIds: [],
      projectIds: [],
    };

    if (!dataAccess.hasFullAccess) {
      const accessRows = await prisma.userAccess.findMany({
        where: { employeeId: employee.id, tenantId },
        select: { clientId: true, projectId: true },
      });
      dataAccess.clientIds = accessRows.filter((r) => r.clientId).map((r) => r.clientId!);
      dataAccess.projectIds = accessRows.filter((r) => r.projectId).map((r) => r.projectId!);
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        avatar: user.avatar,
        phone: user.phone,
      },
      employee: {
        id: employee.id,
        employeeNumber: employee.employeeNumber,
        department: employee.department,
        position: employee.position,
        role: {
          id: employee.role.id,
          name: employee.role.name,
          isSystemRole: employee.role.isSystemRole,
        },
      },
      tenant: {
        ...this.buildTenantPayload(employee.tenant),
        logo: employee.tenant.logo,
      },
      permissions,
      allowedModules,
      sidebarModules,
      dataAccess,
    };
  }

  /**
   * Switch tenant for users with multiple tenant memberships.
   *
   * Security: Verifies user is an active employee of the target tenant
   * via DB lookup. Returns 403 Forbidden if not a member.
   * Issues a new JWT scoped to the validated target tenant.
   */
  async switchTenant(
    userId: string,
    targetTenantId: string,
    metadata: { userAgent?: string; ipAddress?: string; sourceTenantId?: string }
  ): Promise<AuthResponse> {
    const user = await authRepository.findUserById(userId);

    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.USER_NOT_FOUND);
    }

    // ── DB ownership check: user must be an active employee of target tenant
    const employee = user.employees.find(
      (emp) => emp.tenantId === targetTenantId && emp.isActive
    );

    if (!employee) {
      logger.warn('Tenant switch denied — user is not a member', {
        userId: user.id,
        email: user.email,
        targetTenantId,
        sourceTenantId: metadata.sourceTenantId,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      });
      throw new ForbiddenError(
        'You do not have access to this organization',
        ErrorCodes.TENANT_ACCESS_DENIED
      );
    }

    // Get full employee details with permissions
    const employeeWithPermissions = await authRepository.findEmployeeWithPermissions(
      userId,
      targetTenantId
    );

    if (!employeeWithPermissions) {
      throw new NotFoundError('Employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
    }

    this.assertTenantCanAuthenticate(employeeWithPermissions.tenant.status);

    // Generate new tokens for the target tenant (role from DB)
    const tokens = await this.generateTokens(
      user.id,
      user.email,
      targetTenantId,
      employeeWithPermissions.id,
      employeeWithPermissions.role.name,
      metadata
    );

    // Get permissions
    const permissions = employeeWithPermissions.role.permissions.map(
      (rp) => rp.permission.code
    );

    const sidebarModules = getModulesForPermissions(permissions);

    logger.info('Tenant switch successful', {
      userId: user.id,
      email: user.email,
      sourceTenantId: metadata.sourceTenantId || 'none',
      targetTenantId,
      targetTenantName: employeeWithPermissions.tenant.name,
      targetRole: employeeWithPermissions.role.name,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });

    return this.buildAuthResponse({
      user,
      employee: employeeWithPermissions,
      tokens,
      permissions,
      sidebarModules,
    });
  }

  /**
   * Get list of tenants user has access to
   */
  async getUserTenants(userId: string): Promise<any[]> {
    const user = await authRepository.findUserById(userId);

    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.USER_NOT_FOUND);
    }

    return user.employees
      .filter((emp) => emp.isActive)
      .map((emp) => ({
        tenantId: emp.tenant.id,
        tenantName: emp.tenant.name,
        tenantSlug: emp.tenant.slug,
        tenantLogo: emp.tenant.logo,
        role: emp.role.name,
        employeeId: emp.id,
      }));
  }

  /**
   * Verify email address (for email verification flow)
   */
  async verifyEmail(token: string): Promise<void> {
    // This would typically involve:
    // 1. Decoding the verification token
    // 2. Finding the user
    // 3. Marking email as verified
    // For now, this is a stub - implement based on your verification token strategy

    // Example implementation:
    // const decoded = verifyEmailToken(token);
    // await authRepository.updateUser(decoded.userId, {
    //   emailVerified: true,
    //   emailVerifiedAt: new Date(),
    //   status: 'ACTIVE',
    // });

    logger.info('Email verification requested', { token: token.substring(0, 10) + '...' });
    throw new BadRequestError('Email verification not implemented');
  }

  /**
   * Request password reset
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await authRepository.findUserByEmail(email.toLowerCase());

    if (!user) {
      // Don't reveal if user exists or not
      logger.info('Password reset requested for non-existent email', { email });
      return;
    }

    const resetToken = generatePasswordResetToken({
      userId: user.id,
      email: user.email,
      passwordChangedAt: user.passwordChangedAt?.toISOString() || null,
    });
    const resetLink = `${config.frontend.url.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(resetToken)}`;
    const delivery = await tenantMailerService.sendSignupEmail({
      to: user.email,
      subject: 'Reset your ZODO CRM password',
      html: `<p>Hello ${user.firstName || 'there'},</p><p>Use the secure link below to set a new password for your ZODO CRM account.</p><p><a href="${resetLink}">Reset your password</a></p><p>This link expires in one hour. If you did not request this change, you can ignore this email.</p>`,
      text: `Hello ${user.firstName || 'there'},\n\nReset your ZODO CRM password using this secure link:\n${resetLink}\n\nThis link expires in one hour. If you did not request this change, you can ignore this email.`,
    });

    logger.info('Password reset requested', { userId: user.id, email, sent: delivery.sent });
  }

  /**
   * Reset password using reset token
   */
  async resetPassword(token: string, newPassword: string): Promise<{ email: string }> {
    let payload;
    try {
      payload = verifyPasswordResetToken(token);
    } catch {
      throw new BadRequestError('This password reset link is invalid or has expired');
    }

    const user = await authRepository.findUserById(payload.userId);
    if (
      !user
      || user.email.toLowerCase() !== payload.email.toLowerCase()
      || (user.passwordChangedAt?.toISOString() || null) !== payload.passwordChangedAt
    ) {
      throw new BadRequestError('This password reset link is invalid or has already been used');
    }

    const passwordHash = await hashPassword(newPassword);
    const passwordChangedAt = new Date();
    const shouldActivatePendingUser = user.status === 'PENDING_VERIFICATION';

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt,
          ...(shouldActivatePendingUser ? {
            emailVerified: true,
            emailVerifiedAt: user.emailVerifiedAt || passwordChangedAt,
            status: 'ACTIVE' as const,
          } : {}),
        },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: passwordChangedAt, revokedReason: 'PASSWORD_RESET' },
      }),
    ]);

    logger.info('Password reset completed', { userId: user.id, email: user.email });
    return { email: user.email };
  }

  /**
   * Generate access and refresh tokens
   */
  private async generateTokens(
    userId: string,
    email: string,
    tenantId: string,
    employeeId: string,
    role: string,
    metadata: { userAgent?: string; ipAddress?: string }
  ): Promise<TokenResponse> {
    const sessionId = uuidv4();
    const tokenPayload = {
      userId,
      email,
      tenantId,
      employeeId,
      sessionId,
      role,
    };

    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Calculate expiry
    const expiresAt = getTokenExpiry(refreshToken);
    const sessionTimeoutMinutes = await settingsManager.getSessionTimeoutMinutes(tenantId);

    if (!expiresAt) {
      throw new Error('Failed to generate token expiry');
    }

    const sessionExpiry = new Date(Date.now() + sessionTimeoutMinutes * 60 * 1000);
    const effectiveExpiry = expiresAt < sessionExpiry ? expiresAt : sessionExpiry;

    // Store refresh token
    await authRepository.createRefreshToken({
      id: sessionId,
      token: refreshToken,
      userId,
      expiresAt: effectiveExpiry,
      lastSeenAt: new Date(),
      userAgent: metadata.userAgent,
      ipAddress: metadata.ipAddress,
    });

    await authManager.scheduleForcedLogoutForOtherSessions(
      userId,
      sessionId,
      new Date(Date.now() + 30 * 1000),
    );

    // Parse access token expiry for response
    const accessExpiresAt = getTokenExpiry(accessToken);
    const expiresIn = accessExpiresAt
      ? Math.floor((accessExpiresAt.getTime() - Date.now()) / 1000)
      : 900; // Default 15 minutes

    return {
      accessToken,
      refreshToken,
      expiresIn,
      tokenType: 'Bearer',
    };
  }

  /**
   * Generate URL-safe slug from string
   */
  private generateSlug(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 50) + '-' + uuidv4().substring(0, 8);
  }

  private assertTenantCanAuthenticate(status: string): void {
    if (status === 'SUSPENDED') {
      throw new UnauthorizedError(
        'Your organization has been suspended',
        ErrorCodes.TENANT_SUSPENDED
      );
    }

    if (status === 'CANCELLED') {
      throw new UnauthorizedError(
        'Your organization account has been cancelled',
        ErrorCodes.TENANT_SUSPENDED
      );
    }
  }

  private splitFullName(name: string): { firstName: string; lastName: string } {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    return {
      firstName: parts[0] || 'Admin',
      lastName: parts.slice(1).join(' ') || 'User',
    };
  }

  private normalizeStringArray(values: unknown): string[] | undefined {
    if (!Array.isArray(values)) {
      return undefined;
    }

    const normalized = values
      .map((value) => String(value).trim())
      .filter(Boolean);

    return normalized.length ? Array.from(new Set(normalized)) : undefined;
  }

  private resolveTenantAccess(tenant: {
    subscriptionTier?: string | null;
    settings?: unknown;
    subscription?: { planType?: string | null } | null;
  }): {
    plan: string;
    availableModules: string[];
    availableFeatures: string[];
    enabledModules: string[];
    enabledFeatures: string[];
  } {
    const settings =
      tenant.settings && typeof tenant.settings === 'object'
        ? (tenant.settings as Record<string, unknown>)
        : {};

    const configuredModules = this.normalizeStringArray(settings.enabledModules);
    const configuredFeatures = this.normalizeStringArray(settings.uiFeatures);
    const rawPlan = String(
      settings.plan
      || tenant.subscription?.planType
      || tenant.subscriptionTier
      || ''
    )
      .trim()
      .toLowerCase();

    if (isSignupPlan(rawPlan)) {
      const planDefinition = getPlanDefinition(rawPlan);
      return {
        plan: rawPlan,
        availableModules: [...planDefinition.enabledModules],
        availableFeatures: [...planDefinition.uiFeatures],
        enabledModules: configuredModules || [...planDefinition.enabledModules],
        enabledFeatures: configuredFeatures || [...planDefinition.uiFeatures],
      };
    }

    const fullAccess = getFullAccessDefinition();
    return {
      plan: rawPlan || 'legacy',
      availableModules: [...fullAccess.enabledModules],
      availableFeatures: [...fullAccess.uiFeatures],
      enabledModules: configuredModules || [...fullAccess.enabledModules],
      enabledFeatures: configuredFeatures || [...fullAccess.uiFeatures],
    };
  }

  /**
   * The workspace's current plan and module access, read fresh from the database. Signed-in
   * clients refresh their stored tenant from this, so modules unlocked after login (for
   * example once a plan payment is confirmed, NEW-069) apply without signing in again.
   */
  async getTenantAccessPayload(tenantId: string) {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        logo: true,
        settings: true,
        subscriptionTier: true,
        onboardingCompleted: true,
        subscription: { select: { planType: true } },
      },
    });
    if (!tenant) return null;
    return { ...this.buildTenantPayload(tenant), logo: tenant.logo };
  }

  private buildTenantPayload(tenant: {
    id: string;
    name: string;
    slug: string;
    settings?: unknown;
    subscriptionTier?: string | null;
    onboardingCompleted?: boolean;
    subscription?: { planType?: string | null } | null;
  }): {
    id: string;
    name: string;
    slug: string;
    plan: string;
    companyType?: string;
    country?: string;
    onboardingCompleted: boolean;
    availableModules: string[];
    availableFeatures: string[];
    enabledModules: string[];
    enabledFeatures: string[];
  } {
    const settings =
      tenant.settings && typeof tenant.settings === 'object'
        ? (tenant.settings as Record<string, unknown>)
        : {};
    const access = this.resolveTenantAccess(tenant);

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      plan: access.plan,
      companyType: typeof settings.companyType === 'string' ? settings.companyType : undefined,
      country: typeof settings.country === 'string' ? settings.country : undefined,
      onboardingCompleted:
        tenant.onboardingCompleted === true ||
        settings.onboardingCompleted === true,
      availableModules: access.availableModules,
      availableFeatures: access.availableFeatures,
      enabledModules: access.enabledModules,
      enabledFeatures: access.enabledFeatures,
    };
  }

  private buildAuthResponse(params: {
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      avatar?: string | null;
    };
    employee: {
      id: string;
      department?: string | null;
      position?: string | null;
      role: {
        id: string;
        name: string;
        isSystemRole: boolean;
      };
      tenant: {
        id: string;
        name: string;
        slug: string;
        settings?: unknown;
        subscriptionTier?: string | null;
        onboardingCompleted?: boolean;
        subscription?: { planType?: string | null } | null;
      };
    };
    tokens: TokenResponse;
    permissions: string[];
    sidebarModules: string[];
  }): AuthResponse {
    return {
      user: {
        id: params.user.id,
        email: params.user.email,
        firstName: params.user.firstName,
        lastName: params.user.lastName,
        avatar: params.user.avatar || undefined,
      },
      employee: {
        id: params.employee.id,
        role: {
          id: params.employee.role.id,
          name: params.employee.role.name,
          isSystemRole: params.employee.role.isSystemRole,
        },
        department: params.employee.department || undefined,
        position: params.employee.position || undefined,
      },
      tenant: this.buildTenantPayload(params.employee.tenant),
      token: params.tokens.accessToken,
      tokens: params.tokens,
      permissions: params.permissions,
      sidebarModules: params.sidebarModules,
    };
  }

  /**
   * Clean up expired refresh tokens (for scheduled job)
   */
  async cleanupExpiredTokens(): Promise<number> {
    const result = await authRepository.deleteExpiredRefreshTokens();
    logger.info(`Cleaned up ${result.count} expired refresh tokens`);
    return result.count;
  }
}

// Export singleton instance
export const authService = new AuthService();
