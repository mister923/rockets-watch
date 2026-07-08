/**
 * Dev payments handler. No Stripe in local dev — checkout returns null so the
 * client falls back to the manual provider; the webhook just acknowledges. The
 * prod counterpart (worker/payments.ts) does the real Stripe integration.
 */
function send(res, status, obj) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.end(JSON.stringify(obj))
}

/** Returns true if it handled an /api/payments/* request. */
export async function handlePaymentsHttp(req, res, url) {
  if (!url.pathname.startsWith('/api/payments/')) return false
  const route = url.pathname.slice('/api/payments/'.length)
  if (route === 'checkout') return send(res, 200, { url: null, provider: 'manual' }), true
  if (route === 'webhook') return send(res, 200, { received: true }), true
  return send(res, 404, { ok: false, error: 'unknown payments route' }), true
}
