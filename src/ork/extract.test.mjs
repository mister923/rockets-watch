/**
 * Tests the .ORK parser/extractor against the three real OpenRocket files.
 * Bundles the TS pipeline with esbuild (already in the toolchain), then runs
 * extraction and asserts geometry, motor, recovery and flight data.
 *
 *   node src/ork/extract.test.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..', '..')

const out = await esbuild.build({
  entryPoints: [resolve(here, 'index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
})
const bundlePath = '/tmp/ork-bundle.mjs'
writeFileSync(bundlePath, out.outputFiles[0].text)
const { extractOrk, toRocketFields } = await import(bundlePath)

let pass = 0
let fail = 0
const ok = (c, m) => (c ? (pass++, console.log(`  ✓ ${m}`)) : (fail++, console.log(`  ✗ ${m}`)))

const FILES = [
  { file: 'Comprocket2026.ork', apogeeMin: 8000, apogeeMax: 9500, transition: true },
  { file: 'IREC_2026_V2.ork', apogeeMin: 7500, apogeeMax: 8600, transition: false },
  { file: '59_ORK_PR3.ork', apogeeMin: 3200, apogeeMax: 4000, transition: true },
]

for (const { file, apogeeMin, apogeeMax, transition } of FILES) {
  console.log(`\n=== ${file} ===`)
  const bytes = new Uint8Array(readFileSync(`/home/m/Downloads/${file}`))
  const ex = extractOrk(bytes, file)
  const r = ex.rocket
  const f = ex.flight

  // rocket geometry
  ok(!!r.name, `rocket name: ${r.name}`)
  ok(r.lengthM > 0.3 && r.lengthM < 12, `length ${r.lengthM.toFixed(2)} m`)
  ok(r.maxDiameterMm > 20 && r.maxDiameterMm < 600, `max diameter ${r.maxDiameterMm.toFixed(0)} mm`)
  ok(r.massKg > 0.5, `liftoff mass ${r.massKg.toFixed(2)} kg`)
  ok(r.components.length > 5, `${r.components.length} components`)
  ok(r.components.some((c) => c.placement === 'skin'), 'has skin components')
  ok(r.components.some((c) => c.type === 'finset' && c.fins?.count), 'has a fin set with fin count')
  ok(r.components.some((c) => c.type === 'innertube') || !!r.motor, 'motor mount resolved (innertube or bodytube mount)')
  ok(transition === r.components.some((c) => c.type === 'transition'), `transition present = ${transition}`)
  // monotonic axial layout
  const skin = r.components.filter((c) => c.placement === 'skin')
  ok(skin.every((c, i) => i === 0 || c.startM >= skin[i - 1].startM - 1e-6), 'skin components stack monotonically')

  // motor
  ok(!!r.motor?.designation, `motor: ${r.motor?.manufacturer ?? ''} ${r.motor?.designation ?? '?'}`)
  ok(!!r.motor?.motorClass, `motor class: ${r.motor?.motorClass} (avg ${r.motor?.avgThrustN ?? '?'} N)`)
  ok((r.motor?.totalImpulseNs ?? 0) > 100, `total impulse ${Math.round(r.motor?.totalImpulseNs ?? 0)} N·s`)

  // recovery
  ok(r.recovery.length >= 1, `${r.recovery.length} recovery device(s); first deploy: ${r.recovery[0]?.deployEvent}`)

  // flight
  ok(!!f && f.hasData, 'flight data present')
  ok(f.summary.apogeeM > apogeeMin && f.summary.apogeeM < apogeeMax, `apogee ${f.summary.apogeeM.toFixed(0)} m (${Math.round(f.summary.apogeeFt)} ft)`)
  ok(f.trajectory.length >= 50 && f.trajectory.length <= 260, `${f.trajectory.length} trajectory points (downsampled)`)
  ok(f.trajectory.every((p, i) => i === 0 || p.t >= f.trajectory[i - 1].t), 'trajectory time monotonic')
  const phases = new Set(f.events.map((e) => e.phase))
  ok(phases.has('BURNOUT') && phases.has('APOGEE') && phases.has('LANDING'), `events: ${[...phases].join(', ')}`)
  ok(f.events.some((e) => e.phase === 'DROGUE' || e.phase === 'MAIN'), 'has a recovery deployment event')
  const apo = f.events.find((e) => e.phase === 'APOGEE')
  ok(apo && Math.abs((apo.altM ?? 0) - f.summary.apogeeM) < f.summary.apogeeM * 0.08, 'apogee event altitude ≈ max altitude')

  // record mapping
  const rec = toRocketFields(ex)
  ok(!!rec.expectedAltitude && !!rec.motorClass && !!rec.length, `record fields: ${rec.expectedAltitude}, ${rec.motorClass}-class, ${rec.length}`)
}

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
