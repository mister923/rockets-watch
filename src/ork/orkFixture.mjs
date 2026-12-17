/**
 * Builds small OpenRocket files with the same structure as the real ones, so the
 * parser can be tested without a team's private design.
 */
import { strToU8, zipSync } from 'fflate'

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

const tube = (name, length, radius, inner = '', extra = '') =>
  `<bodytube><name>${name}</name>${extra}<material type="bulk" density="1850.0">Fiberglass</material><length>${length}</length><thickness>0.003</thickness><radius>auto ${radius}</radius><subcomponents>${inner}</subcomponents></bodytube>`
const chute = (name, event, altitude) =>
  `<parachute><name>${name}</name><axialoffset method="top">0.1</axialoffset><packedlength>0.2</packedlength><packedradius>0.05</packedradius><cd>0.8</cd><diameter>1.8</diameter><deployevent>${event}</deployevent><deployaltitude>${altitude}</deployaltitude><deploydelay>0.0</deploydelay></parachute>`
const fins = '<trapezoidfinset><name>Fins</name><axialoffset method="bottom">0.0</axialoffset><fincount>4</fincount><material type="bulk" density="1850.0">Fiberglass</material><thickness>0.005</thickness><crosssection>airfoil</crosssection><rootchord>0.3</rootchord><tipchord>0.12</tipchord><sweeplength>0.18</sweeplength><height>0.15</height></trapezoidfinset>'
const motor = (designation) =>
  `<innertube><name>Motor tube</name><axialoffset method="bottom">0.0</axialoffset><length>0.7</length><outerradius>0.049</outerradius><thickness>0.002</thickness><motormount><motor configid="cfg-1"><type>reloadable</type><manufacturer>AeroTech</manufacturer><designation>${designation}</designation><diameter>0.098</diameter><length>0.64</length><delay>none</delay></motor></motormount></innertube>`

/** A flight that burns for `burn` seconds, coasts to `apogee` metres and comes down under two chutes. */
function simulation({ apogee, burn, thrust }) {
  const up = Math.sqrt(apogee) * 0.48
  const mainAt = up + (apogee - 300) / 28
  const end = mainAt + 300 / 6
  const alt = (t) => t <= up ? apogee * (1 - ((up - t) / up) ** 2) : t <= mainAt ? apogee - (t - up) * 28 : Math.max(0, 300 - (t - mainAt) * 6)
  const speed = (t) => t <= up ? (2 * apogee / up) * (1 - t / up) : t <= mainAt ? 28 : 6
  const points = []
  for (let i = 0; i <= 900; i++) {
    const t = (end * i) / 900
    const burning = t <= burn
    points.push(`<datapoint>${[t, alt(t), speed(t), burning ? 80 : 9.8, speed(t) / 340, burning ? thrust : 0, 28 - 6 * Math.min(1, t / burn), 1.9, i < 3 ? 'NaN' : 2.3, i < 3 ? 'NaN' : 2.4].map((n) => (typeof n === 'number' ? n.toFixed(4) : n)).join(',')}</datapoint>`)
  }
  const event = (time, type) => `<event time="${time.toFixed(3)}" type="${type}"/>`
  const events = [event(0, 'launch'), event(0, 'ignition'), event(0.05, 'liftoff'), event(0.3, 'launchrod'), event(burn, 'burnout'), event(up, 'apogee'), event(up + 0.5, 'recoverydevicedeployment'), event(mainAt, 'recoverydevicedeployment'), event(end, 'groundhit'), event(end, 'simulationend')].join('')
  return `<simulations><simulation status="uptodate"><name>Flight</name><conditions><configid>cfg-1</configid></conditions><flightdata maxaltitude="${apogee}" maxvelocity="${(2 * apogee / up).toFixed(2)}" maxacceleration="82.0" maxmach="${(2 * apogee / up / 340).toFixed(3)}" timetoapogee="${up.toFixed(2)}" flighttime="${end.toFixed(2)}" groundhitvelocity="6.0" launchrodvelocity="31.0"><databranch name="Main" types="Time,Altitude,Total velocity,Total acceleration,Mach number,Thrust,Mass,CG location,CP location,Stability margin calibers">${events}${points.join('')}</databranch></flightdata></simulation></simulations>`
}

/** `zipped: false` gives the bare-XML file some OpenRocket versions save. */
export function makeOrk({ name = 'Fixture', apogee = 3000, designation = 'M2500T', burn = 4, thrust = 2500, transition = false, decal = false, stages = 1, zipped = true } = {}) {
  const paint = decal ? '<appearance><paint red="20" green="60" blue="140" alpha="255"/><shine>0.4</shine><decal name="decals/wrap.png" rotation="0.0" edgemode="REPEAT"><center x="0.0" y="0.0"/><offset x="0.1" y="0.0"/><scale x="1.0" y="2.0"/></decal></appearance>' : ''
  const nose = `<nosecone><name>Nose cone</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.6</length><thickness>0.003</thickness><shape>haack</shape><shapeparameter>0.0</shapeparameter><aftradius>auto 0.078</aftradius></nosecone>`
  const avionics = '<masscomponent><name>Flight computer</name><axialoffset method="middle">0.0</axialoffset><packedlength>0.1</packedlength><length>0.1</length><radius>0.04</radius><mass>0.8</mass></masscomponent>'
  const sustainer = [nose, tube('Payload bay', 0.9, 0.078, chute('Main', 'altitude', 300) + chute('Drogue', 'apogee', 0) + avionics, paint), transition ? '<transition><name>Boat tail adapter</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.15</length><thickness>0.003</thickness><shape>conical</shape><foreradius>auto 0.078</foreradius><aftradius>auto 0.066</aftradius></transition>' : '', tube('Booster tube', 1.2, transition ? 0.066 : 0.078, motor(designation) + fins)].join('')
  const stage = (label, inner) => `<stage><name>${label}</name><subcomponents>${inner}</subcomponents></stage>`
  const booster = stages > 1 ? stage('Booster', tube('Booster stage', 1.1, 0.078, motor(designation) + fins)) : ''
  const xml = `<?xml version='1.0' encoding='utf-8'?><openrocket version="1.9" creator="OpenRocket 23.09"><rocket><name>${name}</name><motorconfiguration configid="cfg-1" default="true"/><subcomponents>${stage('Sustainer', sustainer)}${booster}</subcomponents></rocket>${simulation({ apogee, burn, thrust })}</openrocket>`
  if (!zipped) return strToU8(xml)
  return zipSync({ 'rocket.ork': strToU8(xml), ...(decal ? { 'decals/wrap.png': PNG } : {}) })
}
