import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { PERMISSION_DEFINITIONS } from '../src/common/constants/permissions';
import { DEFAULT_ENABLED_MODULES } from '../src/common/constants/modules.guard';
import { ROLE_DEFINITIONS, SYSTEM_ROLES } from '../src/common/constants/roles';

const prisma = new PrismaClient();

const RUN_ID = process.env.QA_RUN_ID || '20260928';
const PASSWORD = process.env.QA_SEED_PASSWORD;

interface QaIdentity {
  email: string;
  firstName: string;
  lastName: string;
  roleName: string;
  employeeNumber: string;
  position: string;
}

async function seedTenant(
  slugSuffix: string,
  identities: QaIdentity[],
): Promise<void> {
  const slug = `qa-${RUN_ID}-${slugSuffix}`;
  const tenant = await prisma.tenant.upsert({
    where: { slug },
    update: {
      name: `QA-${RUN_ID}-${slugSuffix.toUpperCase()} Software`,
      status: 'ACTIVE',
      onboardingCompleted: true,
      settings: {
        productVariant: 'sales-crm',
        enabledModules: DEFAULT_ENABLED_MODULES,
      },
    },
    create: {
      slug,
      name: `QA-${RUN_ID}-${slugSuffix.toUpperCase()} Software`,
      status: 'ACTIVE',
      onboardingCompleted: true,
      settings: {
        productVariant: 'sales-crm',
        enabledModules: DEFAULT_ENABLED_MODULES,
      },
    },
  });

  await prisma.tenantSettings.upsert({
    where: { tenantId: tenant.id },
    update: { timezone: 'America/Toronto', currency: 'CAD' },
    create: {
      tenantId: tenant.id,
      timezone: 'America/Toronto',
      currency: 'CAD',
      invoicePrefix: 'QA-INV-',
      invoiceNextNumber: 1,
    },
  });

  const permissions = await prisma.permission.findMany();
  const permissionByCode = new Map(permissions.map((permission) => [permission.code, permission.id]));
  const roleIds = new Map<string, string>();

  for (const definition of ROLE_DEFINITIONS) {
    const role = await prisma.role.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: definition.name } },
      update: {
        description: definition.description,
        isSystemRole: definition.isSystemRole,
        isDefault: definition.isDefault,
      },
      create: {
        tenantId: tenant.id,
        name: definition.name,
        description: definition.description,
        isSystemRole: definition.isSystemRole,
        isDefault: definition.isDefault,
      },
    });
    roleIds.set(definition.name, role.id);

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const grants = definition.permissions.flatMap((code) => {
      const permissionId = permissionByCode.get(code);
      return permissionId ? [{ roleId: role.id, permissionId }] : [];
    });
    if (grants.length > 0) {
      await prisma.rolePermission.createMany({ data: grants, skipDuplicates: true });
    }
  }

  const passwordHash = await hash(PASSWORD!, 12);
  for (const identity of identities) {
    const user = await prisma.user.upsert({
      where: { email: identity.email },
      update: {
        passwordHash,
        firstName: identity.firstName,
        lastName: identity.lastName,
        tenantId: tenant.id,
        status: 'ACTIVE',
        emailVerified: true,
      },
      create: {
        email: identity.email,
        passwordHash,
        firstName: identity.firstName,
        lastName: identity.lastName,
        tenantId: tenant.id,
        status: 'ACTIVE',
        emailVerified: true,
      },
    });

    await prisma.userPreferences.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });

    const roleId = roleIds.get(identity.roleName);
    if (!roleId) {
      throw new Error(`QA role not found: ${identity.roleName}`);
    }

    await prisma.employee.upsert({
      where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
      update: {
        roleId,
        position: identity.position,
        department: 'Sales',
        isActive: true,
      },
      create: {
        tenantId: tenant.id,
        userId: user.id,
        roleId,
        employeeNumber: identity.employeeNumber,
        position: identity.position,
        department: 'Sales',
        isActive: true,
      },
    });
  }

  await prisma.leadSource.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: `QA-${RUN_ID} Website` } },
    update: { isActive: true, sourceType: 'WEBSITE' },
    create: {
      tenantId: tenant.id,
      name: `QA-${RUN_ID} Website`,
      slug: `qa-${RUN_ID}-website`,
      sourceType: 'WEBSITE',
      category: 'DIGITAL',
      isActive: true,
    },
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Production-readiness QA seeding is disabled in production.');
  }
  if (process.env.QA_SEED_ENABLED !== 'true') {
    throw new Error('Set QA_SEED_ENABLED=true to acknowledge disposable QA data creation.');
  }
  if (!PASSWORD || PASSWORD.length < 12) {
    throw new Error('QA_SEED_PASSWORD must contain at least 12 characters.');
  }

  for (const permission of PERMISSION_DEFINITIONS) {
    await prisma.permission.upsert({
      where: { code: permission.code },
      update: permission,
      create: permission,
    });
  }

  await seedTenant('alpha', [
    {
      email: `qa-${RUN_ID}-admin-alpha@example.invalid`,
      firstName: `QA-${RUN_ID}`,
      lastName: 'Admin Alpha',
      roleName: SYSTEM_ROLES.ADMIN,
      employeeNumber: `QA-${RUN_ID}-A-001`,
      position: 'CRM Administrator',
    },
    {
      email: `qa-${RUN_ID}-sales-alpha@example.invalid`,
      firstName: `QA-${RUN_ID}`,
      lastName: 'Sales Alpha',
      roleName: SYSTEM_ROLES.MANAGER,
      employeeNumber: `QA-${RUN_ID}-A-002`,
      position: 'Sales Manager',
    },
    {
      email: `qa-${RUN_ID}-restricted-alpha@example.invalid`,
      firstName: `QA-${RUN_ID}`,
      lastName: 'Restricted Alpha',
      roleName: SYSTEM_ROLES.VIEWER,
      employeeNumber: `QA-${RUN_ID}-A-003`,
      position: 'Read-only Reviewer',
    },
  ]);

  await seedTenant('beta', [
    {
      email: `qa-${RUN_ID}-admin-beta@example.invalid`,
      firstName: `QA-${RUN_ID}`,
      lastName: 'Admin Beta',
      roleName: SYSTEM_ROLES.ADMIN,
      employeeNumber: `QA-${RUN_ID}-B-001`,
      position: 'CRM Administrator',
    },
  ]);

  console.log(`QA tenants and identities are ready for run ${RUN_ID}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
