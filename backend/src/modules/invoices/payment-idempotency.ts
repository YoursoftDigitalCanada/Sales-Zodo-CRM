import { createHash } from 'crypto';
import { z } from 'zod';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { ledgerMoney } from '../accounting-engine/ledger/ledger-money';

type PaymentRequest = {
    amount: unknown;
    paymentMethod: string;
    paymentDate?: string | Date | null;
    reference?: string | null;
    notes?: string | null;
};

export function parsePaymentIdempotencyKey(header: string | undefined): string | undefined {
    if (header === undefined) return undefined;
    const parsed = z.string().uuid().safeParse(header.trim());
    if (!parsed.success) {
        throw new BadRequestError('Idempotency-Key must be a UUID', ErrorCodes.INVALID_INPUT);
    }
    return parsed.data.toLowerCase();
}

export function paymentRequestFingerprint(invoiceId: string, data: PaymentRequest): string {
    const paymentDate = data.paymentDate == null
        ? null
        : data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate);
    if (paymentDate && Number.isNaN(paymentDate.getTime())) {
        throw new BadRequestError('Payment date is invalid', ErrorCodes.INVALID_INPUT);
    }
    const canonical = [
        'invoice-payment-v1',
        invoiceId,
        ledgerMoney(data.amount, true).toFixed(2),
        data.paymentMethod,
        paymentDate?.toISOString() ?? null,
        data.reference?.trim() || null,
        data.notes ?? null,
    ];
    return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
