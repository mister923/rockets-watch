/**
 * Frequency-desk actions: assign / release / surrender the transmitters
 * declared in each rocket's PR 3 radio inventory (Rocket.radios). The 33cm
 * COTS grid and SRAD number line are pure derivations in frequencyPlan.ts —
 * this service only mutates RadioUnit assignment state.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { SWIFT_HOP_SLOT } from './frequencyPlan';
import type { RadioUnit, RocketSection } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string) {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor: 'freq-desk', action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

function patchUnit(rocketId: string, unitId: string, fn: (u: RadioUnit) => void): void {
  store().update((s) => {
    const r = s.rockets.find((x) => x.id === rocketId);
    const u = r?.radios?.find((x) => x.id === unitId);
    if (!r || !u) return;
    fn(u);
    r.updatedAt = nowISO();
  });
}

export const FreqService = {
  /** Put a COTS tracker on a slot of the 33cm grid (or the Swift hop pool). */
  assignCots(rocketId: string, unitId: string, slotId: string, mhz?: number): void {
    store().update((s) => {
      // A slot holds one active unit — kick anyone already on it (re-assign flow).
      if (slotId !== SWIFT_HOP_SLOT) {
        for (const r of s.rockets) {
          for (const u of r.radios ?? []) {
            if (u.assignedSlotId === slotId && !u.surrenderedAt) {
              u.assignedSlotId = undefined;
              u.assignedMhz = undefined;
              u.assignedAt = undefined;
            }
          }
        }
      }
    });
    patchUnit(rocketId, unitId, (u) => {
      u.assignedSlotId = slotId;
      u.assignedMhz = mhz;
      u.assignedAt = nowISO();
      u.surrenderedAt = undefined;
    });
    audit('freq.assignCots', `${rocketId}/${unitId} → ${slotId}`);
  },

  /** Take a unit off its slot — the slot goes back on the available list. */
  release(rocketId: string, unitId: string): void {
    patchUnit(rocketId, unitId, (u) => {
      u.assignedSlotId = undefined;
      u.assignedMhz = undefined;
      u.assignedAt = undefined;
      u.surrenderedAt = undefined;
    });
    audit('freq.release', `${rocketId}/${unitId}`);
  },

  /** Place (or clear) a SRAD transmitter's center frequency on the number line. */
  setSradCenter(rocketId: string, unitId: string, mhz?: number): void {
    patchUnit(rocketId, unitId, (u) => {
      u.assignedMhz = mhz;
      u.assignedAt = mhz ? nowISO() : undefined;
      if (mhz) u.surrenderedAt = undefined;
    });
    audit('freq.srad', `${rocketId}/${unitId} → ${mhz ?? 'clear'}`);
  },

  /** Section recovered → its frequencies are surrendered (slots free up). */
  surrenderUnit(rocketId: string, unitId: string): void {
    patchUnit(rocketId, unitId, (u) => {
      u.surrenderedAt = nowISO();
    });
    audit('freq.surrender', `${rocketId}/${unitId}`);
  },

  /** Surrender every transmitter on one recovered section. */
  surrenderSection(rocketId: string, section: RocketSection): void {
    store().update((s) => {
      const r = s.rockets.find((x) => x.id === rocketId);
      if (!r) return;
      for (const u of r.radios ?? []) {
        if (u.section === section && !u.surrenderedAt) u.surrenderedAt = nowISO();
      }
      r.updatedAt = nowISO();
    });
    audit('freq.surrenderSection', `${rocketId}/${section}`);
  },
};
