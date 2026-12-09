// Public routes for Meta's WhatsApp webhook. No login: the verify token (GET) and the signature (POST) are the authentication.
import { NextFunction, Request, Response, Router } from 'express';
import { eventsHandler, verifyHandler } from './meta-webhook';

export const metaPublicRoutes = Router();

metaPublicRoutes.get('/meta/whatsapp/webhook', (req: Request, res: Response, next: NextFunction) => {
  verifyHandler(req, res).catch(next);
});
metaPublicRoutes.post('/meta/whatsapp/webhook', (req: Request, res: Response, next: NextFunction) => {
  eventsHandler(req, res).catch(next);
});
