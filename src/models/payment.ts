export type PaymentStatus =
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

export interface Payment {
  id: string;
  /** Integer cents — e.g. 1099 represents $10.99 */
  amount: number;
  status: PaymentStatus;
  /** Cumulative cents refunded so far */
  refundedAmount: number;
  createdAt: string;
  updatedAt: string;
}
