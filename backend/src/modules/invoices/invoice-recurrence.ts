import { addDays, addMonths } from 'date-fns';
import { RECURRING_FREQUENCIES, type RecurringFrequency } from '@contracts/invoice';
import { BadRequestError } from '../../common/errors/HttpErrors';

// Pure recurrence helpers shared by the invoice repository (create/update) and the
// recurring-invoice generator. No database access here.

export function isRecurringFrequency(value: unknown): value is RecurringFrequency {
    return typeof value === 'string' && (RECURRING_FREQUENCIES as readonly string[]).includes(value);
}

/** Moves a date forward by one period. Month-based periods clamp to the month's last day (Jan 31 -> Feb 28). */
export function addRecurringInterval(date: Date, frequency: RecurringFrequency, periods = 1): Date {
    switch (frequency) {
        case 'weekly': return addDays(date, 7 * periods);
        case 'biweekly': return addDays(date, 14 * periods);
        case 'monthly': return addMonths(date, periods);
        case 'quarterly': return addMonths(date, 3 * periods);
        case 'yearly': return addMonths(date, 12 * periods);
        default: throw new BadRequestError(`Unsupported recurring frequency: ${String(frequency)}`);
    }
}

/**
 * First run for a newly recurring invoice: one period after its issue date. A backdated invoice
 * does not produce a burst of catch-up copies: periods already in the past are skipped.
 * Always computed from the issue date (not chained) so month-end dates do not drift.
 */
export function initialNextRecurringAt(issueDate: Date, frequency: RecurringFrequency, now: Date = new Date()): Date {
    let periods = 1;
    let next = addRecurringInterval(issueDate, frequency, periods);
    while (next.getTime() <= now.getTime() && periods < 10_000) {
        periods += 1;
        next = addRecurringInterval(issueDate, frequency, periods);
    }
    return next;
}

type RecurrenceInput = {
    sendReminder?: boolean;
    isRecurring?: boolean;
    recurringFrequency?: string | null;
    recurringParentId?: string | null;
};

type ExistingRecurrence = {
    isRecurring?: boolean | null;
    recurringFrequency?: string | null;
    nextRecurringAt?: Date | null;
    issueDate: Date;
};

function requireFrequency(value: unknown): RecurringFrequency {
    if (!isRecurringFrequency(value)) {
        throw new BadRequestError('Choose how often a recurring invoice repeats (weekly, biweekly, monthly, quarterly or yearly)');
    }
    return value;
}

/** Columns to write when an invoice is created. */
export function recurrenceCreateData(data: RecurrenceInput, issueDate: Date, now: Date = new Date()) {
    const isRecurring = data.isRecurring === true;
    const frequency = isRecurring ? requireFrequency(data.recurringFrequency) : (isRecurringFrequency(data.recurringFrequency) ? data.recurringFrequency : null);
    return {
        sendReminder: data.sendReminder ?? true,
        isRecurring,
        recurringFrequency: frequency,
        nextRecurringAt: isRecurring ? initialNextRecurringAt(issueDate, frequency as RecurringFrequency, now) : null,
        ...(data.recurringParentId ? { recurringParentId: data.recurringParentId } : {}),
    };
}

/**
 * Columns to write when an invoice is updated. Turning recurring on (or changing its frequency)
 * schedules the next run; turning it off clears it. Untouched settings keep their schedule.
 */
export function recurrenceUpdateData(
    data: RecurrenceInput,
    existing: ExistingRecurrence,
    issueDate: Date = existing.issueDate,
    now: Date = new Date(),
) {
    const result: Record<string, unknown> = {};
    if (data.sendReminder !== undefined) result.sendReminder = data.sendReminder;
    if (data.isRecurring === undefined && data.recurringFrequency === undefined) return result;

    const isRecurring = data.isRecurring ?? Boolean(existing.isRecurring);
    const rawFrequency = data.recurringFrequency !== undefined ? data.recurringFrequency : existing.recurringFrequency;
    if (!isRecurring) {
        result.isRecurring = false;
        result.recurringFrequency = isRecurringFrequency(rawFrequency) ? rawFrequency : null;
        result.nextRecurringAt = null;
        return result;
    }

    const frequency = requireFrequency(rawFrequency);
    result.isRecurring = true;
    result.recurringFrequency = frequency;
    const needsSchedule = !existing.isRecurring || existing.recurringFrequency !== frequency || !existing.nextRecurringAt;
    if (needsSchedule) result.nextRecurringAt = initialNextRecurringAt(issueDate, frequency, now);
    return result;
}
