import { Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { paymentStore } from '../store/paymentStore';
import { refundStore } from '../store/refundStore';

export function listRefundsHandler(req: Request, res: Response): void {
  const paymentId = String(req.params['id']);
  const payment = paymentStore.get(paymentId);

  if (!payment) {
    throw new AppError(404, `Payment ${paymentId} not found.`);
  }

  const refunds = refundStore.listByPayment(paymentId);
  res.json({ data: refunds, count: refunds.length });
}
