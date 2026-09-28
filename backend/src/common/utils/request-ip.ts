import { Request } from 'express';

export function getRequestIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}
