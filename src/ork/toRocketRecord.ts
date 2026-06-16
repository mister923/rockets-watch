import type { Rocket } from '../eventData/types';
import type { OrkExtract } from './orkTypes';

/**
 * Map an OpenRocket extraction onto Rocket record fields (so the existing
 * graphics — stat cards, lower thirds, leaderboards — light up automatically),
 * and stash the full extract for the 3D/flight graphics.
 */
export function toRocketFields(ex: OrkExtract): Partial<Rocket> {
  const { rocket: r, flight: f } = ex;
  const fields: Partial<Rocket> = { ork: ex };

  if (r.name) fields.rocketName = r.name;

  if (f?.summary?.apogeeFt) {
    const ft = Math.round(f.summary.apogeeFt);
    fields.expectedAltitude = `${ft.toLocaleString()} FT`;
    fields.expectedAltitudeFt = ft;
  }

  if (r.motor) {
    fields.motorClass = r.motor.motorClass;
    fields.motorType = [r.motor.manufacturer, r.motor.designation].filter(Boolean).join(' ').trim() || undefined;
  }

  fields.length = `${r.lengthM.toFixed(2)} m`;
  fields.diameter = `${Math.round(r.maxDiameterMm)} mm`;
  if (r.massKg) fields.weight = `${r.massKg.toFixed(1)} kg`;
  if (r.motor?.propMassG) fields.propellantMass = `${(r.motor.propMassG / 1000).toFixed(2)} kg`;
  if (r.stageCount > 1) fields.staging = `${r.stageCount} stage`;

  if (r.recovery.length) {
    fields.recoverySystem = r.recovery
      .map((d) => {
        const where =
          d.deployEvent === 'apogee'
            ? 'apogee'
            : d.deployEvent === 'altitude' && d.deployAltitudeM
              ? `${Math.round(d.deployAltitudeM * 3.28084).toLocaleString()} ft`
              : d.deployEvent;
        const dia = d.diameterM ? `${(d.diameterM * 39.37).toFixed(0)}"` : '';
        return `${d.kind === 'streamer' ? 'Streamer' : 'Chute'} ${dia}${where ? ` @ ${where}` : ''}`.trim();
      })
      .join(' · ');
  }

  return fields;
}
