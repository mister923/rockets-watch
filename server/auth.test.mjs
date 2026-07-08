/**
 * Auth seam tests: signed-token round-trip, stateless one-time codes, and the
 * shared RBAC (can / voiceRoleForMembership, bundled from src/eventData/roles.ts).
 *
 *   node server/auth.test.mjs
 */
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import esbuild from 'esbuild'
import { signToken, verifyToken, requestCode, verifyCode } from './auth.mjs'

const here = dirname(fileURLToPath(import.meta.url))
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

// --- stateless one-time codes ---------------------------------------------
const email = 'captain@school.edu'
const code = requestCode(email)
ok(/^\d{6}$/.test(code), `code is 6 digits (${code})`)
ok(verifyCode(email, code) === true, 'correct code verifies')
ok(verifyCode(email, '000000') === false || code === '000000', 'wrong code rejected')
ok(verifyCode('other@school.edu', code) === false, 'code is email-specific')

// --- RBAC (bundle roles.ts) -----------------------------------------------
const out = await esbuild.build({
  entryPoints: [resolve(here, '..', 'src', 'eventData', 'roles.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
})
writeFileSync('/tmp/roles-bundle.mjs', out.outputFiles[0].text)
const { can, voiceRoleForMembership, primaryRole } = await import('/tmp/roles-bundle.mjs')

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
process.exit(fail === 0 ? 0 : 1)
