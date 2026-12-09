// Public routes for Twilio's messaging webhooks. No login: the signature is the authentication.
import { NextFunction, Request, Response, Router } from 'express';
import { inboundHandler, statusHandler } from './messaging-webhook';

export const messagingPublicRoutes = Router();

messagingPublicRoutes.post('/twilio/messaging/inbound', (req: Request, res: Response, next: NextFunction) => {
  inboundHandler(req, res).catch(next);
});
messagingPublicRoutes.post('/twilio/messaging/status', (req: Request, res: Response, next: NextFunction) => {
  statusHandler(req, res).catch(next);
});
