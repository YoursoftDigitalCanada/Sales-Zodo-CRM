// Twilio's webhooks for WhatsApp and SMS (public routes; the signature is the authentication).
//   POST /api/v1/public/twilio/messaging/inbound  a lead's message
//   POST /api/v1/public/twilio/messaging/status   delivery updates
// The body is read raw. The tenant comes from the data (the sender number the message was sent to; the message a
// status is about), never from the caller, and the signature is checked with THAT tenant's token over the public
// address built from the configured API origin (never the request's Host header) and the form fields exactly as
// received. Any failure to authenticate gets the same 403, so nothing can be probed.

import { Request, Response } from 'express';
import { logger } from '../../../common/utils/logger';
import { agentConfig } from '../../ai-agent/agent-config';
import { getSigningToken, tenantBySender } from './messaging-connection';
import { applyStatus, findStatusMessage, FormFields, processInbound, readInbound } from './messaging-inbound';
import { verifyTwilioSignature } from './twilio-messaging';
import { parseTwilioAddress } from './messaging-lead';

export const TWILIO_SIGNATURE_HEADER = 'x-twilio-signature';
const MAX_BODY_BYTES = 64 * 1024;
const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

const reject = (res: Response, status: number, code: string): void => {
  res.status(status).json({ success: false, error: { code } });
};
const forbidden = (res: Response): void => reject(res, 403, 'INVALID_SIGNATURE');

/** The address Twilio called: the configured public API origin plus the path and query of this request. */
export function publicRequestUrl(req: Request): string | null {
  const base = agentConfig.publicApiBase;
  if (!base) return null;
  return `${base.replace(/\/+$/, '')}${req.originalUrl}`;
}

function readFields(req: Request): FormFields | null {
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_BODY_BYTES) return null;
  return [...new URLSearchParams(raw.toString('utf8')).entries()];
}

const fieldOf = (fields: FormFields, name: string) => fields.find(([k]) => k === name)?.[1] ?? '';

async function authentic(req: Request, tenantId: string, fields: FormFields): Promise<boolean> {
  const url = publicRequestUrl(req);
  const token = await getSigningToken(tenantId);
  if (!url || !token) return false;
  return verifyTwilioSignature(token, url, fields, req.get(TWILIO_SIGNATURE_HEADER));
}

/** POST .../inbound */
export async function inboundHandler(req: Request, res: Response): Promise<void> {
  const fields = readFields(req);
  if (!fields) {
    reject(res, 400, 'INVALID_BODY');
    return;
  }
  const to = parseTwilioAddress(fieldOf(fields, 'To'));
  const tenantId = to ? await tenantBySender(to.number, to.channel, { messagingServiceSid: fieldOf(fields, 'MessagingServiceSid'), accountSid: fieldOf(fields, 'AccountSid') }) : null;
  if (!tenantId || !(await authentic(req, tenantId, fields))) {
    forbidden(res);
    return;
  }
  if (!readInbound(fields)) {
    reject(res, 400, 'INVALID_MESSAGE');
    return;
  }

  let result;
  try {
    result = await processInbound(tenantId, fields);
  } catch (error) {
    logger.error('[AI Rep] could not store an inbound message', { error: (error as Error).message });
    reject(res, 500, 'TEMPORARY_ERROR'); // nothing was stored (one transaction), so Twilio's retry is handled normally
    return;
  }
  // An empty answer: Twilio must not reply on our behalf.
  res.status(200).type('text/xml').send(EMPTY_TWIML);
  if (result.after) void result.after();
}

/** POST .../status */
export async function statusHandler(req: Request, res: Response): Promise<void> {
  const fields = readFields(req);
  if (!fields) {
    reject(res, 400, 'INVALID_BODY');
    return;
  }
  const rowId = typeof req.query.m === 'string' ? req.query.m : undefined;
  const message = await findStatusMessage(fields, rowId);
  if (!message || !(await authentic(req, message.tenantId, fields))) {
    forbidden(res);
    return;
  }
  try {
    await applyStatus(message, fields);
  } catch (error) {
    logger.error('[AI Rep] could not apply a delivery status', { error: (error as Error).message });
    reject(res, 500, 'TEMPORARY_ERROR');
    return;
  }
  res.status(200).type('text/xml').send(EMPTY_TWIML);
}
