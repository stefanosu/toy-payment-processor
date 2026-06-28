export interface Refund {
  id: string;
  paymentId: string;
  /** Integer cents */
  amount: number;
  createdAt: string;
}
