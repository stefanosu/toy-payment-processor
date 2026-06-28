import { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { AppError } from '../errors/AppError';
import { paymentStore } from '../store/paymentStore';
import { refundStore } from '../store/refundStore';
import { Refund } from '../models/refund';

interface RefundBody {
  amount: unknown;
}

const REFUNDABLE_STATUSES = new Set(['succeeded', 'partially_refunded']);

export function refundHandler(req: Request, res: Response): void {
  const paymentId = String(req.params['id']);
  const payment = paymentStore.get(paymentId);

  if (!payment) {
    throw new AppError(404, `Payment ${paymentId} not found.`);
  }

  if (!REFUNDABLE_STATUSES.has(payment.status)) {
    throw new AppError(
      422,
      `Payment cannot be refunded — current status is '${payment.status}'.`,
    );
  }

  const rawAmount = (req.body as RefundBody).amount;

  if (typeof rawAmount !== 'number') {
    throw new AppError(422, 'amount must be a number (integer cents).');
  }
  if (!Number.isInteger(rawAmount)) {
    throw new AppError(422, 'amount must be an integer (cents). No decimals allowed.');
  }
  if (rawAmount <= 0) {
    throw new AppError(422, 'amount must be greater than 0.');
  }

  const remaining = payment.amount - payment.refundedAmount;
  if (rawAmount > remaining) {
    throw new AppError(
      422,
      `Refund amount (${rawAmount}) exceeds remaining refundable balance (${remaining}).`,
    );
  }

  const refund: Refund = {
    id: `ref_${randomUUID()}`,
    paymentId: payment.id,
    amount: rawAmount,
    createdAt: new Date().toISOString(),
  };

  refundStore.set(refund);

  // Keep Payment state in sync with the new refund.
  payment.refundedAmount += rawAmount;
  payment.status =
    payment.refundedAmount >= payment.amount ? 'refunded' : 'partially_refunded';
  payment.updatedAt = refund.createdAt;
  paymentStore.set(payment);

  res.status(201).json(refund);
}
