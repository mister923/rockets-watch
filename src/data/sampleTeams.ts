import type { TeamData } from '../cue/cueTypes';

/**
 * Sample team presets. Add your own entries here (or edit live from /control).
 * Drop converted .glb models into public/models/ and reference them as
 * modelUrl: '/models/your-rocket.glb'. Empty modelUrl → built-in placeholder.
 */
export const SAMPLE_TEAMS: TeamData[] = [
  {
    id: 'astra',
    teamName: 'TEAM ASTRA',
    schoolName: 'WESTERN TECH ROCKETRY',
    rocketName: 'AEGIS Mk II',
    targetAltitude: '10,000 FT',
    altitudeLabel: 'TARGET ALTITUDE',
    division: 'COLLEGIATE HIGH-POWER',
    motorClass: 'M-CLASS',
    launchWindow: 'WINDOW A',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
    modelUrl: '',
  },
  {
    id: 'nova',
    teamName: 'NOVA ROCKETRY',
    schoolName: 'PACIFIC STATE UNIVERSITY',
    rocketName: 'HYPERION',
    targetAltitude: '30,000 FT',
    altitudeLabel: 'TARGET ALTITUDE',
    division: 'COLLEGIATE HIGH-POWER',
    motorClass: 'O-CLASS',
    launchWindow: 'WINDOW B',
    primaryColor: '#2979ff',
    secondaryColor: '#e3f2ff',
    accentColor: '#b388ff',
    modelUrl: '',
  },
  {
    id: 'iron-comet',
    teamName: 'IRON COMET',
    schoolName: 'GREAT LAKES INSTITUTE OF TECHNOLOGY',
    rocketName: 'FORGEFIRE',
    targetAltitude: '10,000 FT',
    altitudeLabel: 'TARGET ALTITUDE',
    division: 'COLLEGIATE HIGH-POWER',
    motorClass: 'N-CLASS',
    launchWindow: 'WINDOW C',
    primaryColor: '#d32f2f',
    secondaryColor: '#9aa7b3',
    accentColor: '#ffb300',
    modelUrl: '',
  },
];

export function getTeamById(id: string): TeamData | undefined {
  return SAMPLE_TEAMS.find((t) => t.id === id);
}

export const DEFAULT_TEAM: TeamData = SAMPLE_TEAMS[0];
