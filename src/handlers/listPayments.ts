import { Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { PaymentStatus } from '../models/payment';
import { paymentStore } from '../store/paymentStore';

const VALID_STATUSES = new Set<PaymentStatus>([
  'pending',
  'succeeded',
  'failed',
  'refunded',
  'partially_refunded',
]);

export function listPaymentsHandler(req: Request, res: Response): void {
  const rawStatus = req.query['status'];

  if (rawStatus !== undefined && typeof rawStatus !== 'string') {
    throw new AppError(422, 'status query parameter must be a string.');
  }

  if (rawStatus !== undefined && !VALID_STATUSES.has(rawStatus as PaymentStatus)) {
    throw new AppError(
      422,
      `Invalid status '${rawStatus}'. Must be one of: ${[...VALID_STATUSES].join(', ')}.`,
    );
  }

  const payments = paymentStore.listAll(rawStatus as PaymentStatus | undefined);
  res.json({ data: payments, count: payments.length });
}
