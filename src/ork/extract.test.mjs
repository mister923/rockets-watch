/**
 * Tests the .ORK parser/extractor on generated OpenRocket files (orkFixture.mjs).
 * Bundles the TS pipeline with esbuild (already in the toolchain), then runs
 * extraction and asserts geometry, motor, recovery and flight data.
 *
 *   node src/ork/extract.test.mjs
 */
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import esbuild from 'esbuild'
import { makeOrk } from './orkFixture.mjs'

const here = dirname(fileURLToPath(import.meta.url))

const out = await esbuild.build({
  entryPoints: [resolve(here, 'index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
})
const { extractOrk, toRocketFields } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`)

let pass = 0
let fail = 0
const ok = (c, m) => (c ? (pass++, console.log(`  ✓ ${m}`)) : (fail++, console.log(`  ✗ ${m}`)))

const FILES = [
  { file: 'transition.ork', build: { name: 'Tall One', apogee: 8800, designation: 'O3400IM', transition: true }, stages: 1, transition: true, decals: 0 },
  { file: 'plain-xml.ork', build: { name: 'Two Stage', apogee: 8000, designation: 'N2000W', stages: 2, zipped: false }, stages: 2, transition: false, decals: 0 },
  { file: 'decal.ork', build: { name: 'Painted', apogee: 3500, designation: 'M1850W', transition: true, decal: true }, stages: 1, transition: true, decals: 1 },
]

for (const { file, build, stages, transition, decals } of FILES) {
  console.log(`\n=== ${file} ===`)
  const bytes = makeOrk(build)
  const ex = extractOrk(bytes, file)
  const r = ex.rocket
  const f = ex.flight

  // rocket geometry
  ok(r.name === build.name, `rocket name: ${r.name}`)
  ok(r.stageCount === stages, `${r.stageCount} stage(s)`)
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
  ok(r.motor?.designation === build.designation, `motor: ${r.motor?.manufacturer ?? ''} ${r.motor?.designation ?? '?'}`)
  ok(r.motor?.motorClass === build.designation[0], `motor class: ${r.motor?.motorClass} (avg ${r.motor?.avgThrustN ?? '?'} N)`)
  ok((r.motor?.totalImpulseNs ?? 0) > 100, `total impulse ${Math.round(r.motor?.totalImpulseNs ?? 0)} N·s`)

  // recovery
  ok(r.recovery.length >= 1, `${r.recovery.length} recovery device(s); first deploy: ${r.recovery[0]?.deployEvent}`)

  // flight
  ok(!!f && f.hasData, 'flight data present')
  ok(f.summary.apogeeM === build.apogee, `apogee ${f.summary.apogeeM.toFixed(0)} m (${Math.round(f.summary.apogeeFt)} ft)`)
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

  // decals — wrap/skin images packed beside rocket.ork, + parsed <decal> transforms
  const decalCount = ex.decals ? Object.keys(ex.decals).length : 0
  ok(decalCount === decals, `${decalCount} decal image(s) extracted (expected ${decals})`)
  if (decals > 0) {
    ok(Object.values(ex.decals).every((u) => u.startsWith('data:image/')), 'decals are data: image URLs')
    const decalComps = r.components.filter((c) => c.appearance?.decal)
    ok(decalComps.length >= 1, `${decalComps.length} component(s) carry a <decal>`)
    ok(decalComps.every((c) => ex.decals[c.appearance.decal.src] !== undefined), 'every component decal resolves to an extracted image')
    const d = decalComps[0]?.appearance?.decal
    ok(!!d && ['STICKER', 'REPEAT', 'EDGE'].includes(d.edgemode) && !!d.scale && !!d.offset && !!d.center, `decal transform parsed (edgemode ${d?.edgemode})`)
  }
}

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
