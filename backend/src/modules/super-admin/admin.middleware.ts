import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { prisma } from '../../config/database';

interface AdminTokenPayload {
    adminId: string;
    email: string;
    role: string;
}

// Extend Express Request
declare global {
    namespace Express {
        interface Request {
            admin?: AdminTokenPayload;
        }
    }
}

/**
 * Admin authentication middleware — completely separate from CRM auth.
 * Uses ADMIN_JWT_SECRET (or falls back to JWT_ACCESS_SECRET).
 * Only SuperAdmin accounts can pass this middleware.
 */
export async function adminAuthenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ success: false, message: 'Admin authentication required' });
        return;
    }

    const token = authHeader.split(' ')[1];

    let payload: AdminTokenPayload;
    try {
        payload = jwt.verify(token, config.admin.jwtSecret) as AdminTokenPayload;
    } catch (error: any) {
        if (error.name === 'TokenExpiredError') {
            res.status(401).json({ success: false, message: 'Admin token expired' });
        } else {
            res.status(401).json({ success: false, message: 'Invalid admin token' });
        }
        return;
    }

    if (!payload.adminId) {
        res.status(401).json({ success: false, message: 'Invalid admin token' });
        return;
    }

    try {
        const admin = await prisma.superAdmin.findUnique({
            where: { id: payload.adminId },
            select: { id: true, email: true, role: true, isActive: true },
        });

        if (!admin || !admin.isActive) {
            res.status(401).json({ success: false, message: 'Admin account is inactive' });
            return;
        }

        if (!['SUPER_ADMIN', 'MANAGER'].includes(admin.role)) {
            res.status(403).json({ success: false, message: 'Insufficient admin privileges' });
            return;
        }

        req.admin = { adminId: admin.id, email: admin.email, role: admin.role };
        next();
    } catch (error) {
        next(error);
    }
}
