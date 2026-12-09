// The multi-channel plan: an ordered list of steps (email or call, with a day
// offset). When no plan is stored it is built from emailSteps / stepGapDays so
// tenants that never set one keep exactly the Phase 1 behaviour.

import { z } from 'zod';
import { AiRepPlanStep, PLAN_CHANNELS, PLAN_CONDITIONS, TEMPLATE_PURPOSES } from './ai-rep.types';

export const planStepSchema = z
  .object({
    channel: z.enum(PLAN_CHANNELS),
    day: z.number().int().min(0).max(90),
    purpose: z.enum(TEMPLATE_PURPOSES).optional(),
    onlyIf: z.enum(PLAN_CONDITIONS).optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    const message = step.channel === 'WHATSAPP' || step.channel === 'SMS';
    if (message && !step.purpose) ctx.addIssue({ code: 'custom', path: ['purpose'], message: 'a WhatsApp or SMS step needs a purpose (INTRO, MISSED_CALL or FOLLOW_UP)' });
    if (!message && step.purpose) ctx.addIssue({ code: 'custom', path: ['purpose'], message: 'only a WhatsApp or SMS step has a purpose' });
    if (!message && step.onlyIf) ctx.addIssue({ code: 'custom', path: ['onlyIf'], message: 'only a WhatsApp or SMS step can have a condition' });
  });

export const planSchema = z
  .array(planStepSchema)
  .min(1)
  .max(12)
  .superRefine((steps, ctx) => {
    if (!steps.length) return; // the min(1) rule reports it
    if (steps[0].day !== 0) ctx.addIssue({ code: 'custom', message: 'the first step must be on day 0' });
    for (let i = 1; i < steps.length; i++) {
      if (steps[i].day < steps[i - 1].day) {
        ctx.addIssue({ code: 'custom', message: 'days must not go backwards' });
        break;
      }
    }
    const seen = new Set<string>();
    for (const s of steps) {
      const key = `${s.channel}:${s.day}`;
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'the same channel cannot appear twice on the same day' });
        break;
      }
      seen.add(key);
    }
    if (!steps.some((s) => s.channel === 'EMAIL')) ctx.addIssue({ code: 'custom', message: 'the plan needs at least one email' });
  });

export interface ResolvedPlan {
  steps: AiRepPlanStep[];
  /** true when the tenant stored its own plan; false when built from emailSteps / stepGapDays. */
  custom: boolean;
}

/** The default plan when both calls and messaging are on (Phase 3). */
export const DEFAULT_MESSAGING_PLAN: AiRepPlanStep[] = [
  { channel: 'EMAIL', day: 0 },
  { channel: 'CALL', day: 1 },
  { channel: 'WHATSAPP', day: 1, purpose: 'MISSED_CALL', onlyIf: 'LAST_CALL_UNANSWERED' },
  { channel: 'EMAIL', day: 3 },
  { channel: 'CALL', day: 5 },
  { channel: 'WHATSAPP', day: 7, purpose: 'FOLLOW_UP' },
  { channel: 'EMAIL', day: 12 },
];

export const DEFAULT_PLAN: AiRepPlanStep[] = [
  { channel: 'EMAIL', day: 0 },
  { channel: 'CALL', day: 1 },
  { channel: 'EMAIL', day: 3 },
  { channel: 'CALL', day: 5 },
  { channel: 'EMAIL', day: 7 },
  { channel: 'EMAIL', day: 12 },
];

const FALLBACK_LAST_GAP_DAYS = 3;

export function resolvePlan(settings: { plan?: unknown; emailSteps: number; stepGapDays: unknown }): ResolvedPlan {
  const parsed = planSchema.safeParse(settings.plan);
  if (parsed.success) return { steps: parsed.data, custom: true };
  const gaps = Array.isArray(settings.stepGapDays) && settings.stepGapDays.every((v) => typeof v === 'number') ? (settings.stepGapDays as number[]) : [0, 3, 7, 12];
  return { steps: gaps.slice(0, settings.emailSteps).map((day) => ({ channel: 'EMAIL' as const, day })), custom: false };
}

/** Which plan step is next. A custom plan counts every finished step; the default counts emails sent. */
export function planPosition(enrollment: { step: number; planStep?: number | null }, custom: boolean): number {
  return custom ? Math.max(enrollment.planStep ?? 0, enrollment.step) : enrollment.step;
}

export const emailCount = (steps: AiRepPlanStep[]): number => steps.filter((s) => s.channel === 'EMAIL').length;

/**
 * When, and of which channel, the action after the step at `position` is due.
 * After the last step the last gap is used again so the plan can close.
 */
export function nextPlanAction(steps: AiRepPlanStep[], position: number, now: Date): { at: Date; channel: AiRepPlanStep['channel'] } {
  const next = steps[position + 1];
  let days: number;
  if (next) {
    days = Math.max(next.day - (steps[position]?.day ?? next.day), 0);
  } else {
    const n = steps.length;
    days = n >= 2 ? steps[n - 1].day - steps[n - 2].day : FALLBACK_LAST_GAP_DAYS;
  }
  return { at: new Date(now.getTime() + Math.max(days, 0) * 24 * 60 * 60_000), channel: next?.channel ?? 'EMAIL' };
}
