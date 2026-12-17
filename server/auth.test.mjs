/**
 * Dev-server auth tests: signed tokens, the password sign-in over real HTTP
 * against a throwaway SQLite file, and the shared RBAC bundled from
 * src/eventData/roles.ts. The Worker's own rules are covered in depth by
 * scripts/test-account-access.mjs; this proves the dev server runs the same ones.
 *
 *   node server/auth.test.mjs
 */
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'rw-auth-'))
// Set before the modules load: never this machine's dev database, never a real email.
process.env.EVENT_DB_PATH = join(scratch, 'event.db')
process.env.AUTH_SECRET = 'isolated-test-secret'
process.env.RESEND_API_KEY = ''
const { authenticate, devSession, handleAccountsHttp, handleAuthHttp, signToken, verifyToken } = await import('./auth.mjs')

let pass = 0
let fail = 0
const ok = (c, m) => (c ? (pass++, console.log(`  ✓ ${m}`)) : (fail++, console.log(`  ✗ ${m}`)))

console.log('\nAuth seam test\n')

// --- tokens ---------------------------------------------------------------
const user = { id: 'usr-1', email: 'A@School.EDU' }
const token = signToken(user)
const principal = verifyToken(token)
ok(principal && principal.userId === 'usr-1', 'valid token verifies to the user')
ok(verifyToken(token.slice(0, -2) + 'xy') === null, 'tampered signature rejected')
ok(verifyToken('garbage') === null, 'garbage token rejected')
ok(verifyToken('') === null, 'empty token rejected')

// --- sign-in over HTTP -------------------------------------------------------
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (await handleAuthHttp(req, res, url)) return
  if (await handleAccountsHttp(req, res, url)) return
  res.statusCode = 404
  res.end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const printed = []
const log = console.log
const call = async (method, path, body, bearer) => {
  console.log = (line) => printed.push(String(line))
  try {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: await res.json().catch(() => null) }
  } finally {
    console.log = log
  }
}
const auth = (route, body, bearer) => call('POST', `/api/auth/${route}`, body ?? {}, bearer)
const bearer = (t) => ({ headers: { authorization: `Bearer ${t}` } })
const email = 'captain@school.edu'
const password = 'orbit lantern 42'

ok((await auth('request-code', { email })).status === 200, 'a code can be requested')
const code = /login code for captain@school\.edu: (\d{6})/.exec(printed.join('\n'))?.[1]
ok(!!code, 'the code is printed to the console')
ok((await auth('request-code', { email })).body.code === 'code_just_sent', 'asking again within a minute is refused, as in production')
ok((await auth('set-password', { email, code: code === '000000' ? '111111' : '000000', password })).body.code === 'bad_code', 'wrong code rejected')
ok((await auth('set-password', { email: 'other@school.edu', code, password })).body.code === 'bad_code', 'code is email-specific')
const first = (await auth('set-password', { email, code, password, displayName: 'Cap' })).body
ok(first.ok && !!first.token, 'the right code sets a password and signs in')
ok((await auth('set-password', { email, code, password: 'another one 99' })).body.code === 'bad_code', 'a used code is rejected')
ok((await auth('login', { email, password: 'not it at all' })).status === 401, 'wrong password rejected')
const second = (await auth('login', { email, password })).body
ok(second.ok && !!second.token, 'email and password sign in')
ok(authenticate(bearer(second.token))?.email === email, 'the dev /api/db check accepts the session')
ok((await auth('sign-out-everywhere', {}, second.token)).status === 200, 'sign out everywhere')
ok(authenticate(bearer(first.token)) === null && authenticate(bearer(second.token)) === null, 'both sessions have ended for /api/db')
ok((await call('GET', '/api/auth/me', null, first.token)).status === 401, 'and for /api/auth/me')

const legacyUser = { id: first.user.id, email }
const legacyBody = Buffer.from(JSON.stringify({ sub: legacyUser.id, email, exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url')
const legacy = `${legacyBody}.${createHmac('sha256', 'isolated-test-secret').update(legacyBody).digest('base64url')}`
ok(authenticate(bearer(legacy)) === null, 'a token from before passwords ends with sign out everywhere too')

const staff = devSession('helper@school.edu')
ok(authenticate(bearer(staff))?.email === 'helper@school.edu', 'devSession signs local scripts in')
ok((await call('POST', '/api/db/memberships?event=irec-2026', { userId: first.user.id, role: 'superAdmin', eventId: null }, staff)).status === 403, 'an ordinary account cannot grant itself a role')
ok((await call('GET', '/api/db/users?event=irec-2026')).status === 401, 'the list of accounts needs sign-in')
server.close()

// --- RBAC (bundle roles.ts) -----------------------------------------------
const out = await esbuild.build({
  entryPoints: [resolve(here, '..', 'src', 'eventData', 'roles.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
})
const { can, voiceRoleForMembership, primaryRole } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const judge = [{ id: 'm1', role: 'judge', eventId: 'e1', createdAt: 'T' }]
ok(can(judge, 'e1', 'scoresheet.write') === true, 'judge can write scoresheets on e1')
ok(can(judge, 'e1', 'team.approve') === false, 'judge cannot approve teams')
ok(can(judge, 'e2', 'scoresheet.write') === false, 'membership is event-scoped (not e2)')

const superAdmin = [{ id: 'm2', role: 'superAdmin', eventId: null, createdAt: 'T' }]
ok(can(superAdmin, 'any-event', 'event.manage') === true, 'global superAdmin can do anything anywhere')

const captain = [{ id: 'm3', role: 'teamCaptain', eventId: 'e1', teamId: 't1', createdAt: 'T' }]
ok(can(captain, 'e1', 'team.editOwn', { teamId: 't1' }) === true, 'captain edits own team')
ok(can(captain, 'e1', 'team.editOwn', { teamId: 't2' }) === false, 'captain cannot edit another team')

ok(voiceRoleForMembership({ role: 'queueManager' }) === 'queue', 'queueManager → queue voice role')
ok(voiceRoleForMembership({ role: 'padManager', padGroup: 'solid' }) === 'solids', 'padManager(solid) → solids')
ok(voiceRoleForMembership({ role: 'judge' }) === null, 'judge has no voice role')
ok(primaryRole([...judge, ...captain], 'e1') === 'judge', 'primaryRole picks highest privilege')

console.log(`\n${pass} passed, ${fail} failed\n`)
try {
  rmSync(scratch, { recursive: true, force: true })
} catch {
  // Windows keeps the open database locked; it is in the temp folder.
}
process.exit(fail === 0 ? 0 : 1)
