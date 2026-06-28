import { Refund } from '../models/refund';

class RefundStore {
  private readonly refunds = new Map<string, Refund>();

  get(id: string): Refund | undefined {
    return this.refunds.get(id);
  }

  set(refund: Refund): void {
    this.refunds.set(refund.id, refund);
  }

  listByPayment(paymentId: string): Refund[] {
    return Array.from(this.refunds.values()).filter(
      (r) => r.paymentId === paymentId,
    );
  }

  _reset(): void {
    this.refunds.clear();
  }
}

export const refundStore = new RefundStore();
