import { Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { paymentStore } from '../store/paymentStore';

export function getPaymentHandler(req: Request, res: Response): void {
  const id = String(req.params['id']);
  const payment = paymentStore.get(id);

  if (!payment) {
    throw new AppError(404, `Payment ${id} not found.`);
  }

  res.json(payment);
}
