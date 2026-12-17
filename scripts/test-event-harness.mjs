/** Runs the real Worker code against an in-memory database, for the test-event-* scripts. */
import { readFileSync, readdirSync } from 'node:fs';
import Database from 'better-sqlite3';
import { build } from 'esbuild';

export const SECRET = 'isolated-test-secret';

export async function startWorker() {
  const sqlite = new Database(':memory:');
  for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  let queries = 0;
  const DB = { prepare(sql) {
    let values = [];
    const statement = { bind(...args) { if (args.length > 100) throw new Error('D1 allows 100 bound parameters'); values = args; return this; },
      execute() { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: r.changes } }; },
      async first() { queries++; return sqlite.prepare(sql).get(...values) ?? null; },
      async all() { queries++; return { results: sqlite.prepare(sql).all(...values) }; },
      async run() { queries++; return statement.execute(); } };
    return statement;
  }, async batch(statements) { queries += statements.length; return sqlite.transaction(() => statements.map((s) => s.execute()))(); } };
  const bundle = await build({ stdin: { contents: `export * from './worker/db.ts'; export * from './worker/auth.ts'; export { default as worker } from './worker/index.ts';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
  const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  const env = { DB, AUTH_SECRET: SECRET, AUTHZ_ENFORCE: '1' };
  return { m, env, sqlite, queries: () => queries, fetch: (url, init) => m.worker.fetch(new Request(`https://test${url}`, init), env, {}) };
}
