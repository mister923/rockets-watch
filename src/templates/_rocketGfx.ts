import type { GraphicBinding } from '../graphics/registry/graphicTypes';
import type { EventState } from '../eventData/types';
import { teamView } from '../eventData/selectors';
import { sampleOrkExtract } from '../ork/sampleExtract';
import type { OrkExtract } from '../ork/orkTypes';

/**
 * Shared payload for the rocket 3D + flight graphics: the OpenRocket extraction
 * (geometry + motor + flight sim) plus team identity/colours. A team without an
 * uploaded .ork resolves to null: the sample rocket must never carry its name.
 */
export interface RocketGfxData {
  teamName?: string;
  teamNumber?: string;
  university?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  /** The name the team registered; the one inside the .ork is often a working title. */
  rocketName?: string;
  extract: OrkExtract;
}

export function resolveRocketGfx(binding: GraphicBinding, state: EventState): RocketGfxData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view?.rocket?.ork) return null;
  return {
    teamName: view.team.teamName,
    teamNumber: view.team.teamNumber,
    university: view.team.universityName,
    primaryColor: view.team.primaryColor,
    secondaryColor: view.team.secondaryColor,
    accentColor: view.team.accentColor,
    rocketName: view.rocket.rocketName || undefined,
    extract: view.rocket.ork,
  };
}

export function sampleRocketGfx(): RocketGfxData {
  return {
    teamName: 'TEAM ASTRA',
    teamNumber: '042',
    university: 'WESTERN TECH',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
    extract: sampleOrkExtract(),
  };
}
