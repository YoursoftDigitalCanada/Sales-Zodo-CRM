// POST /api/v1/public/ai-rep/voice-events/:tenantId — the AI agent platform's result webhook.
// Public (no login): the HMAC signature is the authentication.
import { NextFunction, Request, Response, Router } from 'express';
import { callToolHandler } from './call-tools';
import { voiceEventsHandler } from './voice-webhook';

export const voiceEventsPublicRoutes = Router();

voiceEventsPublicRoutes.post('/ai-rep/voice-events/:tenantId', (req: Request, res: Response, next: NextFunction) => {
  voiceEventsHandler(req, res).catch(next);
});

// POST .../voice-events/:tenantId/tools/:tool - the tools the AI uses during a live call (signed like the result webhook).
voiceEventsPublicRoutes.post('/ai-rep/voice-events/:tenantId/tools/:tool', (req: Request, res: Response, next: NextFunction) => {
  callToolHandler(req, res).catch(next);
});
