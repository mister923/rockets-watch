import { createContext, useContext } from 'react';

/**
 * The host publishes how the 1920x1080 design stage is currently scaled into
 * its container. Templates that own a WebGL canvas (the rocket intro) read this
 * to keep their canvas DPR-crisp; pure-DOM templates ignore it.
 */
export interface StageInfo {
  scale: number;
  designW: number;
  designH: number;
}

export const StageContext = createContext<StageInfo>({ scale: 1, designW: 1920, designH: 1080 });

export const useStage = (): StageInfo => useContext(StageContext);
