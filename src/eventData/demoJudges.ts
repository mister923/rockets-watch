/**
 * A deterministic roster of demo accounts for exercising the judge-assignment and
 * View-as flows. PURE DATA (no service/React imports) so the Node seed script can
 * esbuild-bundle it. Deterministic ids make both the script and the in-app button
 * idempotent (INSERT OR REPLACE by id). Emails are obviously fake.
 *
 * The in-app seeding function `seedDemoJudges(eventId)` lives in services.ts (it
 * needs UserService/MembershipService); this file is just the roster.
 */
import type { OrgRole } from './types';

export interface DemoAccount {
  displayName: string;
  email: string;
  /** Defaults to 'judge'. superAdmin memberships are platform-global (eventId=null). */
  role?: OrgRole;
}

export const DEMO_JUDGES: DemoAccount[] = [
  { displayName: 'Dr. Elena Rivera', email: 'judge.rivera@demo.rockets.watch' },
  { displayName: 'Marcus Chen', email: 'judge.chen@demo.rockets.watch' },
  { displayName: 'Priya Nair', email: 'judge.nair@demo.rockets.watch' },
  { displayName: 'Tom Okafor', email: 'judge.okafor@demo.rockets.watch' },
  { displayName: 'Sofia Alvarez', email: 'judge.alvarez@demo.rockets.watch' },
  { displayName: 'James Whitfield', email: 'judge.whitfield@demo.rockets.watch' },
  { displayName: 'Hana Kobayashi', email: 'judge.kobayashi@demo.rockets.watch' },
  { displayName: 'Liam O’Brien', email: 'judge.obrien@demo.rockets.watch' },
  { displayName: 'Amara Boateng', email: 'judge.boateng@demo.rockets.watch' },
  { displayName: 'Viktor Petrov', email: 'judge.petrov@demo.rockets.watch' },
  { displayName: 'Grace Sullivan', email: 'judge.sullivan@demo.rockets.watch' },
  { displayName: 'Rahul Mehta', email: 'judge.mehta@demo.rockets.watch' },
  // A couple of org accounts so the View-as demo can show non-judge perspectives.
  { displayName: 'Dana Fields (Event Admin)', email: 'admin.fields@demo.rockets.watch', role: 'eventAdmin' },
  { displayName: 'Chris Vaughn (Registration)', email: 'reg.vaughn@demo.rockets.watch', role: 'registration' },
  { displayName: 'Sam Root (Super Admin)', email: 'root@demo.rockets.watch', role: 'superAdmin' },
];

/** Deterministic slug used for both user id and membership id. */
export function demoSlug(email: string): string {
  return email.split('@')[0].replace(/[^a-z0-9]+/gi, '-').toLowerCase();
}
