// POST /api/v1/public/ai-rep/voice-events/:tenantId — the AI agent platform's result webhook.
// Public (no login): the HMAC signature is the authentication.
import { NextFunction, Request, Response, Router } from 'express';
import { voiceEventsHandler } from './voice-webhook';

export const voiceEventsPublicRoutes = Router();

voiceEventsPublicRoutes.post('/ai-rep/voice-events/:tenantId', (req: Request, res: Response, next: NextFunction) => {
  voiceEventsHandler(req, res).catch(next);
});
