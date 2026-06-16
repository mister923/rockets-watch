import type { GraphicBinding } from '../graphics/registry/graphicTypes';
import type { EventState } from '../eventData/types';
import { teamView } from '../eventData/selectors';
import { sampleOrkExtract } from '../ork/sampleExtract';
import type { OrkExtract } from '../ork/orkTypes';

/**
 * Shared payload for the rocket 3D + flight graphics: the OpenRocket extraction
 * (geometry + motor + flight sim) plus team identity/colours. Falls back to the
 * built-in sample extract when the bound team has no uploaded .ork (dev gallery,
 * previews), so every rocket graphic always renders something real-looking.
 */
export interface RocketGfxData {
  teamName?: string;
  teamNumber?: string;
  university?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  extract: OrkExtract;
}

export function resolveRocketGfx(binding: GraphicBinding, state: EventState): RocketGfxData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  return {
    teamName: view.team.teamName,
    teamNumber: view.team.teamNumber,
    university: view.team.universityName,
    primaryColor: view.team.primaryColor,
    secondaryColor: view.team.secondaryColor,
    accentColor: view.team.accentColor,
    extract: view.rocket?.ork ?? sampleOrkExtract(),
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
