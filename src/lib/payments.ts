/**
 * Payment provider seam. Same swappable-adapter shape as the auth seam: the app
 * records payments through one interface, so going live with Stripe (Phase 10) is
 * a config swap, not a rewrite. "manual" is the default (an admin records a
 * payment); "stripe" starts a hosted checkout via the server.
 */

export type PaymentProviderId = 'manual' | 'stripe';

export interface CheckoutRequest {
  eventId: string;
  teamId: string;
  feeKey: string;
  amount: number;
  currency: string;
  email?: string;
}

export interface CheckoutResult {
  /** URL to redirect the payer to, or null for manual (recorded directly). */
  checkoutUrl: string | null;
  provider: PaymentProviderId;
  ref?: string;
}

export interface PaymentProvider {
  id: PaymentProviderId;
  createCheckout(req: CheckoutRequest): Promise<CheckoutResult>;
}

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

/** Manual: no external checkout — an admin marks the payment paid. */
export const manualProvider: PaymentProvider = {
  id: 'manual',
  async createCheckout(): Promise<CheckoutResult> {
    return { checkoutUrl: null, provider: 'manual' };
  },
};

/** Stripe: asks the server to open a hosted checkout session (wired in Phase 10). */
export const stripeProvider: PaymentProvider = {
  id: 'stripe',
  async createCheckout(req: CheckoutRequest): Promise<CheckoutResult> {
    const res = await fetch(`${apiBase()}/api/payments/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (!res.ok) throw new Error(`Checkout failed (${res.status})`);
    const data = (await res.json()) as { url?: string; ref?: string };
    return { checkoutUrl: data.url ?? null, provider: 'stripe', ref: data.ref };
  },
};

const PROVIDERS: Record<PaymentProviderId, PaymentProvider> = {
  manual: manualProvider,
  stripe: stripeProvider,
};

/** Active provider. Manual until Stripe is configured (?pay=stripe or env later). */
export function activePaymentProvider(): PaymentProvider {
  try {
    const q = new URLSearchParams(window.location.search).get('pay');
    if (q === 'stripe') return PROVIDERS.stripe;
  } catch {
    /* default */
  }
  return PROVIDERS.manual;
}
