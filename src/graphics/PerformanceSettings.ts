import type { PerformanceMode } from '../cue/cueTypes';

/**
 * Per-mode effect budgets. Everything expensive scales off this so a single
 * cue (SET_PERFORMANCE_MODE) can pull the whole package down to laptop-safe
 * levels: particle counts, trail/ghost copies, DPR cap, smoke density.
 */
export interface QualityProfile {
  dprCap: number;
  sparkBudget: number;
  smokeBudget: number;
  atmosphereBudget: number;
  streakBudget: number;
  ghostCount: number;
  flameSegments: number;
  smokeEmissionScale: number;
}

export const QUALITY_PROFILES: Record<PerformanceMode, QualityProfile> = {
  quality: {
    dprCap: 2,
    sparkBudget: 600,
    smokeBudget: 220,
    atmosphereBudget: 140,
    streakBudget: 36,
    ghostCount: 6,
    flameSegments: 48,
    smokeEmissionScale: 1,
  },
  performance: {
    dprCap: 1,
    sparkBudget: 220,
    smokeBudget: 90,
    atmosphereBudget: 50,
    streakBudget: 16,
    ghostCount: 3,
    flameSegments: 24,
    smokeEmissionScale: 0.55,
  },
};
