/**
 * IREC sponsor reference data — bronze tier and above.
 *
 * Source of truth: https://www.esrarocket.org/what-is-irec (sponsor wall).
 * Logos were downloaded into public/sponsors/ so the broadcast overlay never
 * hotlinks an external CDN (OBS sources must keep working if the site is down).
 *
 * `plate` is the readable backing chosen per logo: most marks are dark/colour
 * ink → a white plate; a few are knockout/white ink → a dark plate. (Chosen by
 * inspecting each logo's ink luminance — see the Sponsors graphic.)
 *
 * SolidWorks is listed as a bronze sponsor but has no logo on the source page,
 * so it carries no `logo` and renders as a styled text wordmark instead.
 */

export type SponsorTier = 'sponsoring' | 'platinum' | 'gold' | 'silver' | 'bronze';

export interface Sponsor {
  name: string;
  tier: SponsorTier;
  /** Path under public/ — omit to render the name as a text wordmark. */
  logo?: string;
  /** Backing card colour that makes the logo legible over footage. */
  plate: 'light' | 'dark';
}

/** Display label + rank (lower = higher tier) for each tier. */
export const SPONSOR_TIERS: Record<SponsorTier, { label: string; rank: number }> = {
  sponsoring: { label: 'Sponsoring Partner', rank: 0 },
  platinum: { label: 'Platinum Sponsor', rank: 1 },
  gold: { label: 'Gold Sponsor', rank: 2 },
  silver: { label: 'Silver Sponsor', rank: 3 },
  bronze: { label: 'Bronze Sponsor', rank: 4 },
};

/** Bronze and above, ordered high → low tier (page order within a tier). */
export const SPONSORS: Sponsor[] = [
  { name: 'LandBridge', tier: 'sponsoring', logo: '/sponsors/landbridge.png', plate: 'light' },
  { name: 'Protospace MFG', tier: 'platinum', logo: '/sponsors/protospace.png', plate: 'light' },
  { name: 'Onshape', tier: 'gold', logo: '/sponsors/onshape.png', plate: 'dark' },
  { name: 'Blue Origin', tier: 'silver', logo: '/sponsors/blue-origin.png', plate: 'light' },
  { name: 'Space Dynamics Laboratory', tier: 'bronze', logo: '/sponsors/sdl.png', plate: 'light' },
  { name: 'Anduril', tier: 'bronze', logo: '/sponsors/anduril.png', plate: 'light' },
  { name: 'AST SpaceMobile', tier: 'bronze', logo: '/sponsors/ast.png', plate: 'light' },
  { name: 'Perseus Defense', tier: 'bronze', logo: '/sponsors/perseus.png', plate: 'light' },
  { name: 'SolidWorks', tier: 'bronze', plate: 'light' },
  { name: 'Ansys', tier: 'bronze', logo: '/sponsors/ansys.png', plate: 'light' },
  { name: 'Karman', tier: 'bronze', logo: '/sponsors/karman.png', plate: 'light' },
  { name: 'SpaceX', tier: 'bronze', logo: '/sponsors/spacex.png', plate: 'light' },
];

/** All bronze-and-above sponsors, sorted by tier (SPONSORS is already bronze+). */
export const bronzeAndAbove = (): Sponsor[] =>
  [...SPONSORS].sort((a, b) => SPONSOR_TIERS[a.tier].rank - SPONSOR_TIERS[b.tier].rank);
