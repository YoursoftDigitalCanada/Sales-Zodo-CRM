// Shared types and constants for the AI Sales Rep.

export interface AiRepProduct {
  name: string;
  description: string;
  idealFor?: string;
  price?: string;
  benefits?: string[];
}

export interface AiRepKnowledge {
  pitch: string;
  products: AiRepProduct[];
  offers?: string[];
  faqs?: Array<{ question: string; answer: string }>;
  objections?: Array<{ objection: string; answer: string }>;
  callToAction: string;
  bookingLink?: string;
  tone?: 'friendly' | 'formal';
  neverSay?: string[];
}

export const AI_REP_MODES = ['APPROVE_FIRST', 'AUTOPILOT'] as const;
export type AiRepMode = (typeof AI_REP_MODES)[number];

export const ENROLLMENT_STATUSES = ['PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'WAITING_HUMAN', 'COMPLETED', 'STOPPED'] as const;
export type AiRepStatus = (typeof ENROLLMENT_STATUSES)[number];

export const OUTCOMES = ['INTERESTED', 'NOT_INTERESTED', 'NO_RESPONSE', 'OPTED_OUT', 'UNREACHABLE', 'TAKEN_OVER', 'MEETING_BOOKED'] as const;
export type AiRepOutcome = (typeof OUTCOMES)[number];

export const EVENT_TYPES = [
  'ENROLLED',
  'PRODUCT_CHOSEN',
  'DRAFT_READY',
  'DRAFT_APPROVED',
  'EMAIL_SENT',
  'REPLY_RECEIVED',
  'AUTO_REPLIED',
  'HANDOVER',
  'RESCHEDULED',
  'PAUSED',
  'RESUMED',
  'STOPPED',
  'COMPLETED',
  'TAKEN_OVER',
  'SKIPPED',
  'CALL_STARTED',
  'CALL_FINISHED',
  'DO_NOT_CALL',
  'MESSAGE_SENT',
  'MESSAGE_RECEIVED',
  'MESSAGE_FAILED',
  'OPT_OUT',
  'OPT_IN',
  'DECIDED',
  'DETAILS_FOUND',
  'MEETING_OFFERED',
  'MEETING_BOOKED',
  'MEETING_CANCELLED',
  'MEETING_RESCHEDULED',
  'MEETING_REMINDER',
  'CALL_TOOL',
  'CALL_FOLLOW_UP',
  'ERROR',
] as const;
export type AiRepEventType = (typeof EVENT_TYPES)[number];

export const REPLY_CATEGORIES = [
  'interested',
  'question',
  'meeting_request',
  'not_interested',
  'unsubscribe',
  'out_of_office',
  'wrong_person',
  'other',
] as const;
export type AiRepReplyCategory = (typeof REPLY_CATEGORIES)[number];

/** Lead statuses that end AI outreach. */
export const CLOSED_LEAD_STATUSES = ['WON', 'LOST', 'DUPLICATE', 'UNQUALIFIED', 'OUT_OF_SERVICE_AREA'] as const;

/** Which approved WhatsApp template a message is for. */
export const TEMPLATE_PURPOSES = ['INTRO', 'MISSED_CALL', 'FOLLOW_UP'] as const;
export type AiRepTemplatePurpose = (typeof TEMPLATE_PURPOSES)[number];

export const PLAN_CHANNELS = ['EMAIL', 'CALL', 'WHATSAPP', 'SMS'] as const;
export type AiRepPlanChannel = (typeof PLAN_CHANNELS)[number];
/** A step that runs only when its condition holds; otherwise it is skipped with a reason. */
export const PLAN_CONDITIONS = ['LAST_CALL_UNANSWERED'] as const;
export type AiRepPlanCondition = (typeof PLAN_CONDITIONS)[number];
export interface AiRepPlanStep {
  channel: AiRepPlanChannel;
  day: number;
  /** WHATSAPP and SMS steps: what the message is for (picks the WhatsApp template and the wording). */
  purpose?: AiRepTemplatePurpose;
  onlyIf?: AiRepPlanCondition;
}

/** Final call statuses the platform reports. */
export const FINAL_CALL_STATUSES = ['COMPLETED', 'NO_ANSWER', 'BUSY', 'VOICEMAIL', 'FAILED', 'CANCELLED'] as const;
export const SALES_OUTCOMES = [
  'INTERESTED',
  'MEETING_REQUESTED',
  'CALLBACK_REQUESTED',
  'NOT_INTERESTED',
  'WRONG_NUMBER',
  'DO_NOT_CALL',
  'UNCLEAR',
] as const;
