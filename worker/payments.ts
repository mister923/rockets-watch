/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { recordPaymentPaid } from './db';

/**
 * Stripe payment endpoints (prod). The client's stripe PaymentProvider posts to
 * /api/payments/checkout; Stripe redirects the payer, then calls our webhook,
 * which reconciles the payment row. Guarded by STRIPE_SECRET_KEY — with no key
 * configured, checkout returns null (the app falls back to manual recording).
 *
 * NOTE: requires a real Stripe account + `wrangler secret put STRIPE_SECRET_KEY`
 * and `STRIPE_WEBHOOK_SECRET`, and end-to-end testing before go-live.
 */

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}

/** Only Stripe knows the webhook secret. Without one configured, no webhook is accepted. */
async function fromStripe(env: Env, header: string | null, body: string): Promise<boolean> {
  if (!env.STRIPE_WEBHOOK_SECRET || !header) return false;
  const parts = header.split(',').map((p) => p.trim().split('=') as [string, string]);
  const time = parts.find(([k]) => k === 't')?.[1];
  if (!time || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, v] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v)) continue;
    if (await crypto.subtle.verify('HMAC', key, Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16)), enc.encode(`${time}.${body}`))) return true;
  }
  return false;
}

export async function handlePayments(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return json({ ok: true });
  const route = url.pathname.slice('/api/payments/'.length);

  if (route === 'checkout' && req.method === 'POST') {
    const body = (await req.json()) as { eventId: string; teamId: string; feeKey: string; amount: number; currency?: string; email?: string };
    if (!env.STRIPE_SECRET_KEY) return json({ url: null, provider: 'manual' });
    const origin = url.origin;
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('success_url', `${origin}/team-portal?paid=1`);
    params.set('cancel_url', `${origin}/team-portal`);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', (body.currency ?? 'usd').toLowerCase());
    params.set('line_items[0][price_data][product_data][name]', `${body.feeKey} fee`);
    params.set('line_items[0][price_data][unit_amount]', String(Math.round((body.amount ?? 0) * 100)));
    params.set('metadata[eventId]', body.eventId);
    params.set('metadata[teamId]', body.teamId);
    params.set('metadata[feeKey]', body.feeKey);
    params.set('metadata[amount]', String(body.amount ?? 0));
    if (body.email) params.set('customer_email', body.email);
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });
    const data = (await res.json()) as { url?: string; id?: string; error?: unknown };
    if (!res.ok) return json({ url: null, error: data.error }, 502);
    return json({ url: data.url ?? null, ref: data.id, provider: 'stripe' });
  }

  if (route === 'webhook' && req.method === 'POST') {
    const text = await req.text();
    if (!(await fromStripe(env, req.headers.get('stripe-signature'), text))) return json({ error: 'invalid signature' }, 400);
    const evt = JSON.parse(text) as { type?: string; data?: { object?: { metadata?: Record<string, string> } } };
    if (evt.type === 'checkout.session.completed') {
      const md = evt.data?.object?.metadata ?? {};
      if (md.eventId && md.teamId && md.feeKey) {
        await recordPaymentPaid(env, { eventId: md.eventId, teamId: md.teamId, feeKey: md.feeKey, amount: Number(md.amount ?? 0), providerRef: 'stripe' });
      }
    }
    return json({ received: true });
  }

  return json({ ok: false, error: 'unknown payments route' }, 404);
}
