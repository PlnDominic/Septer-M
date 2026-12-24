import type { CheckoutData, Currency, Region } from '@septer-m/shared';

export interface OrderLine {
  slug: string;
  name: string;
  qty: number;
  /** Minor units at time of purchase. */
  unitPrice: number;
}

/** Order shape used by the admin. */
export interface Order {
  number: string;
  createdAt: string;
  region: Region;
  currency: Currency;
  email: string;
  address: CheckoutData['address'];
  payment: CheckoutData['payment'];
  shipping: { id: string; label: string; detail: string; cost: number };
  lines: OrderLine[];
  subtotal: number;
  total: number;
}
