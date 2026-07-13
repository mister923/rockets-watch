/**
 * auth.mjs — mint real bearer tokens for demo identities without email.
 *
 * The dev auth is a stateless HMAC one-time code (server/auth.mjs). We import
 * requestCode() from the server module itself, so the derivation can never
 * drift, then exchange it through the real /api/auth endpoints.
 */
import { requestCode } from '../../../server/auth.mjs';
import { BASE } from '../demo.config.mjs';

const tokens = new Map();

export async function tokenFor(email) {
  if (tokens.has(email)) return tokens.get(email);
  const req = await fetch(`${BASE}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!req.ok) throw new Error(`request-code(${email}) → ${req.status}`);
  const res = await fetch(`${BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code: requestCode(email) }),
  });
  const body = await res.json();
  if (!res.ok || !body.ok) throw new Error(`verify(${email}) → ${res.status} ${JSON.stringify(body)}`);
  tokens.set(email, body.token);
  return body.token;
}
