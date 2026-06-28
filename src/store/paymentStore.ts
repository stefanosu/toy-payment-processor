import { Payment, PaymentStatus } from '../models/payment';

export interface PaymentStoreConfig {
  /**
   * Probability (0–1) that a charge will be marked as 'failed'.
   * Set to 0 for deterministic success, 1 for deterministic failure.
   * Defaults to 0.2.
   */
  simulateFailureRate: number;
}

class PaymentStore {
  private readonly payments = new Map<string, Payment>();
  public config: PaymentStoreConfig = { simulateFailureRate: 0.2 };

  get(id: string): Payment | undefined {
    return this.payments.get(id);
  }

  set(payment: Payment): void {
    this.payments.set(payment.id, payment);
  }

  listAll(status?: PaymentStatus): Payment[] {
    const all = Array.from(this.payments.values());
    if (!status) {
      return all;
    }
    return all.filter((p) => p.status === status);
  }

  /** Returns true if this charge attempt should be treated as a failure. */
  shouldFail(): boolean {
    return Math.random() < this.config.simulateFailureRate;
  }

  /** For testing: replace the entire store contents. */
  _reset(): void {
    this.payments.clear();
  }
}

export const paymentStore = new PaymentStore();
