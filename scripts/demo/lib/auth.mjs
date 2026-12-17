/**
 * auth.mjs — bearer tokens for demo identities without email, from the dev
 * server's own session helper over the demo database.
 */
import { EVENT_DB_PATH } from '../demo.config.mjs';

process.env.EVENT_DB_PATH = EVENT_DB_PATH;
const { devSession } = await import('../../../server/auth.mjs');

const tokens = new Map();

export async function tokenFor(email) {
  if (!tokens.has(email)) tokens.set(email, devSession(email));
  return tokens.get(email);
}
