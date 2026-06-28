import { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { AppError } from '../errors/AppError';
import { paymentStore } from '../store/paymentStore';
import { Payment } from '../models/payment';

interface ChargeBody {
  amount: unknown;
}

function validateAmount(raw: unknown): number {
  if (typeof raw !== 'number') {
    throw new AppError(422, 'amount must be a number (integer cents).');
  }
  if (!Number.isInteger(raw)) {
    throw new AppError(422, 'amount must be an integer (cents). No decimals allowed.');
  }
  if (raw <= 0) {
    throw new AppError(422, 'amount must be greater than 0.');
  }
  if (raw > Number.MAX_SAFE_INTEGER) {
    throw new AppError(422, 'amount exceeds maximum safe integer value.');
  }
  return raw;
}

export function chargeHandler(req: Request, res: Response): void {
  const { amount: rawAmount } = req.body as ChargeBody;
  const amount = validateAmount(rawAmount);

  const now = new Date().toISOString();
  const status = paymentStore.shouldFail() ? 'failed' : 'succeeded';

  const payment: Payment = {
    id: `pay_${randomUUID()}`,
    amount,
    status,
    refundedAmount: 0,
    createdAt: now,
    updatedAt: now,
  };

  paymentStore.set(payment);
  res.status(201).json(payment);
}
