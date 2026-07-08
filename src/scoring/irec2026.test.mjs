/**
 * Golden-case tests for the IREC 2026 scoring engine.
 * Bundles the TS scheme with esbuild (already in the toolchain), then asserts the
 * math against the Rules & Requirements document.
 *
 *   node src/scoring/irec2026.test.mjs
 */
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))

const out = await esbuild.build({
  entryPoints: [resolve(here, 'index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
})
const bundlePath = '/tmp/scoring-bundle.mjs'
writeFileSync(bundlePath, out.outputFiles[0].text)
const { computeIrec2026, irec2026Scheme, getScheme } = await import(bundlePath)

let pass = 0
let fail = 0
const ok = (c, m) => (c ? (pass++, console.log(`  ✓ ${m}`)) : (fail++, console.log(`  ✗ ${m}`)))
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol

// --- input builders --------------------------------------------------------
const pfPass = { present: true, correctness: true, completeness: true, timeliness: true, namingPenalty: false }
const allProgressPass = { entry: pfPass, pr1: pfPass, pr2: pfPass, pr3: pfPass }

// full marks for every criterion in a component, from the scheme's expected ids
const maxFor = (component) => {
  const rubric = irec2026Scheme.defaultRubrics('t').find((r) => r.component === component)
  const m = {}
  for (const s of rubric.sections) for (const c of s.criteria) m[c.id] = c.maxPoints
  return m
}
const TR_FULL = maxFor('technicalReport')
const DI_FULL = maxFor('designImplementation')

const baseInput = (over = {}) => ({
  schemeId: 'irec2026',
  category: '30k-cots',
  progress: allProgressPass,
  technicalReport: { ...TR_FULL },
  designImplementation: { ...DI_FULL },
  dtegCompliant: true,
  apogeeTargetFt: 30000,
  apogeeActualFt: 30000,
  recoverySuccess: true,
  ledger: [],
  declaredApogeeFt: 30000,
  ...over,
})

// === 1. Perfect 1000 =======================================================
console.log('\n=== perfect score ===')
{
  const r = computeIrec2026(baseInput())
  ok(r.components.progress.points === 60, `progress = ${r.components.progress.points} / 60`)
  ok(r.components.technicalReport.points === 200, `technical report = ${r.components.technicalReport.points} / 200`)
  ok(r.components.designImplementation.points === 240, `design & impl = ${r.components.designImplementation.points} / 240`)
  ok(r.components.flight.points === 500, `flight = ${r.components.flight.points} / 500`)
  ok(r.finalScore === 1000, `final = ${r.finalScore} / 1000`)
  ok(r.disqualified === false, 'not disqualified')
  ok(r.eligibility.categoryPlacementEligible === true, 'category-placement eligible')
  ok(r.awards.barrowman.percentError === 0, `Barrowman %err = ${r.awards.barrowman.percentError}`)
}

// === 2. Apogee formula =====================================================
console.log('\n=== apogee accuracy formula ===')
{
  // 30k target, 3000 ft off → 350 − (350/9000)*3000 = 233.33
  const r = computeIrec2026(baseInput({ apogeeActualFt: 27000 }))
  ok(near(r.components.flight.apogee.points, 233.33), `apogee 3000ft off = ${r.components.flight.apogee.points} (≈233.33)`)
  // 10k target, 20000 actual → error 10000 → raw negative → clamp 0
  const r2 = computeIrec2026(baseInput({ category: '10k-cots', apogeeTargetFt: 10000, apogeeActualFt: 20000 }))
  ok(r2.components.flight.apogee.points === 0, `apogee out of band clamps to 0 (got ${r2.components.flight.apogee.points})`)
  // no scored flight → 0 and ineligible
  const r3 = computeIrec2026(baseInput({ apogeeActualFt: null }))
  ok(r3.components.flight.apogee.points === 0, 'no scored flight → apogee 0')
  ok(r3.eligibility.categoryPlacementEligible === false, 'no scored flight → ineligible')
}

// === 3. DTEG build-quality cap =============================================
console.log('\n=== DTEG cap ===')
{
  const r = computeIrec2026(baseInput({ dtegCompliant: false }))
  ok(r.components.designImplementation.buildQualityRaw === 120, `build raw = ${r.components.designImplementation.buildQualityRaw}`)
  ok(r.components.designImplementation.buildQuality === 60, `build capped to ${r.components.designImplementation.buildQuality}`)
  ok(r.components.designImplementation.buildQualityCapped === true, 'cap flag set')
  ok(r.components.designImplementation.points === 180, `design & impl = ${r.components.designImplementation.points} (120 + 60)`)
}

// === 4. Late submission ⇒ DQ (score preserved) =============================
console.log('\n=== late ⇒ DQ ===')
{
  const late = { ...pfPass, timeliness: false }
  const r = computeIrec2026(baseInput({ progress: { ...allProgressPass, pr2: late } }))
  ok(r.disqualified === true, 'disqualified on late submission')
  ok(r.dqReasons.some((x) => /Late/.test(x)), `dq reason: ${r.dqReasons.join('; ')}`)
  ok(r.finalScore > 0, `score preserved despite DQ (final = ${r.finalScore})`)
  ok(r.eligibility.categoryPlacementEligible === false, 'DQ ⇒ ineligible')
}

// === 5. Naming −5 on the submission ========================================
console.log('\n=== naming −5 ===')
{
  const named = { ...pfPass, namingPenalty: true }
  const r = computeIrec2026(baseInput({ progress: { ...allProgressPass, pr1: named } }))
  ok(r.components.progress.points === 55, `progress = ${r.components.progress.points} (60 − 5)`)
  ok(r.disqualified === false, 'naming penalty alone is not a DQ')
}

// === 6. Conduct penalties + DQ threshold ===================================
console.log('\n=== conduct penalties ===')
{
  const conduct = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'conduct', points: -20, label: `Conduct ${i + 1}`, code: 'unsafe.other' }))
  const r2 = computeIrec2026(baseInput({ ledger: conduct(2) }))
  ok(r2.disqualified === false, '2 conduct instances → not DQ')
  ok(r2.finalScore === 960, `2×−20 applied → ${r2.finalScore}`)
  const r3 = computeIrec2026(baseInput({ ledger: conduct(3) }))
  ok(r3.disqualified === true, '3 conduct instances → DQ')
  ok(r3.dqReasons.some((x) => /conduct/i.test(x)), `dq reason: ${r3.dqReasons.join('; ')}`)
  ok(r3.finalScore === 940, `3×−20 applied, score preserved → ${r3.finalScore}`)
}

// === 7. Payload violation −100 & cube bonus +50 ============================
console.log('\n=== payload penalty / cube bonus ===')
{
  const r = computeIrec2026(baseInput({ ledger: [{ kind: 'payload', points: -100, label: 'Mass', code: 'payload.mass' }] }))
  ok(r.finalScore === 900, `payload −100 → ${r.finalScore}`)
  ok(r.penalties.length === 1 && r.bonuses.length === 0, 'penalty classified correctly')
  // Bonus is added "in addition to earned score" (§2.8.1.7) — not capped at 1000.
  const r2 = computeIrec2026(baseInput({ ledger: [{ kind: 'cubeBonus', points: 50, label: 'Payload Cube' }] }))
  ok(r2.finalScore === 1050, `cube +50 added on top of earned (${r2.finalScore})`)
  ok(r2.bonuses.length === 1, 'bonus classified correctly')
  // On a non-perfect base the +50 is unambiguous
  const r3 = computeIrec2026(baseInput({ recoverySuccess: false, ledger: [{ kind: 'cubeBonus', points: 50, label: 'Payload Cube' }] }))
  ok(r3.finalScore === 900, `850 earned + 50 cube = ${r3.finalScore}`)
}

// === 8. Barrowman % error ==================================================
console.log('\n=== Barrowman ===')
{
  const r = computeIrec2026(baseInput({ declaredApogeeFt: 30000, apogeeActualFt: 28500 }))
  ok(near(r.awards.barrowman.percentError, 5.0), `%err = ${r.awards.barrowman.percentError} (≈5.0)`)
}

// === 9. Rubric validation + registry =======================================
console.log('\n=== rubric validation / registry ===')
{
  ok(getScheme('irec2026') === irec2026Scheme, 'registry resolves irec2026')
  ok(getScheme('nope') === undefined, 'unknown scheme → undefined')
  const rubric = irec2026Scheme.defaultRubrics('irec-2026').find((r) => r.component === 'technicalReport')
  ok(irec2026Scheme.validateRubric(rubric).length === 0, 'seeded rubric validates clean')
  const broken = { ...rubric, sections: rubric.sections.slice(1) } // drop Completeness section
  ok(irec2026Scheme.validateRubric(broken).some((p) => /Missing/.test(p)), 'dropping a criterion is flagged')
}

// === 10. Podium / Technical Achievement ====================================
console.log('\n=== podium ===')
{
  const r = computeIrec2026(baseInput({ podium: { furfaro: 28, moore: 25, hoult: 30, presentation: 9 } }))
  ok(r.awards.technicalAchievement?.total === 92, `podium total = ${r.awards.technicalAchievement?.total} (28+25+30+9)`)
}

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
