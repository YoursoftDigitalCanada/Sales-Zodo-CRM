import { Prisma } from '@prisma/client';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { ErrorCodes } from '../../../common/errors/errorCodes';

const MAX_LEDGER_AMOUNT = new Prisma.Decimal('9999999999999.99');

export function ledgerMoney(value: unknown, positive = false): Prisma.Decimal {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    throw new BadRequestError('Amount must be a valid monetary value', ErrorCodes.INVALID_INPUT);
  }
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(String(value));
  } catch {
    throw new BadRequestError('Amount must be a valid monetary value', ErrorCodes.INVALID_INPUT);
  }
  if (!amount.isFinite() || amount.decimalPlaces() > 2) {
    throw new BadRequestError('Amount must have cent precision', ErrorCodes.INVALID_INPUT);
  }
  if (amount.abs().greaterThan(MAX_LEDGER_AMOUNT)) {
    throw new BadRequestError('Amount exceeds ledger precision', ErrorCodes.INVALID_INPUT);
  }
  if (positive && !amount.greaterThan(0)) {
    throw new BadRequestError('Amount must be greater than zero', ErrorCodes.INVALID_INPUT);
  }
  return amount;
}

export function ledgerMoneyString(value: unknown, positive = false): string {
  return ledgerMoney(value, positive).toFixed(2);
}
