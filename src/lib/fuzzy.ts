/**
 * Tiny dependency-free fuzzy matcher.
 *
 * Scores a query against a string the way an editor's command palette does:
 * exact substrings win, contiguous runs and word-boundary hits get bonuses,
 * and a subsequence match (chars in order, gaps allowed) still counts. Returns
 * `null` when the query can't be matched at all so callers can filter it out.
 *
 * Used by TeamSelect and the spectator directory so every team lookup ranks
 * across team number, team name and university with the same behaviour.
 */

import type { Team, User } from '../eventData/types';

const isBoundary = (ch: string | undefined): boolean =>
  ch === undefined || /[\s\-_/.,#&]/.test(ch);

/**
 * Match `query` against `text`. Higher is better; `null` means no match.
 * An empty query scores 0 (neutral — every candidate "matches").
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  if (!text) return null;
  const t = text.toLowerCase();

  // Fast path: exact substring. Reward matches at the start or on a word
  // boundary, and lightly penalise matches buried deep in a long string.
  const idx = t.indexOf(q);
  if (idx !== -1) {
    const boundary = idx === 0 || isBoundary(t[idx - 1]);
    return 1000 + (boundary ? 60 : 0) - idx * 0.5 - (t.length - q.length) * 0.1;
  }

  // Subsequence: every query char appears in order, gaps allowed.
  let score = 0;
  let qi = 0;
  let prev = -2;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      let s = 8;
      if (ti === prev + 1) s += 10; // contiguous run
      if (isBoundary(t[ti - 1])) s += 14; // start of a word
      score += s;
      prev = ti;
      qi++;
    }
  }
  if (qi < q.length) return null; // ran out of text before matching all of query
  return score - t.length * 0.1; // mild preference for tighter strings
}

/** Weighted fields a team is searched across (team name ranks highest). */
function teamFields(team: Team): Array<{ text: string; weight: number }> {
  const number = (team.teamNumber ?? '').toString();
  return [
    { text: team.teamName ?? '', weight: 1 },
    { text: team.universityName ?? '', weight: 0.9 },
    { text: number, weight: 1 },
    { text: number ? `#${number}` : '', weight: 1 },
    { text: [team.city, team.state, team.country].filter(Boolean).join(' '), weight: 0.6 },
    // Combined haystack so queries spanning fields ("42 sky", "skyward colorado") match.
    { text: `#${number} ${team.teamName ?? ''} ${team.universityName ?? ''}`, weight: 0.8 },
  ];
}

/** Best fuzzy score for a team across all its searchable fields, or `null`. */
export function scoreTeam(team: Team, query: string): number | null {
  if (!query.trim()) return 0;
  let best: number | null = null;
  for (const { text, weight } of teamFields(team)) {
    if (!text) continue;
    const s = fuzzyScore(query, text);
    if (s != null) {
      const weighted = s * weight;
      if (best == null || weighted > best) best = weighted;
    }
  }
  return best;
}

/**
 * Filter + rank teams by fuzzy match. Empty query returns the input order
 * unchanged; otherwise best matches come first, ties broken by team number.
 */
export function searchTeams(teams: Team[], query: string): Team[] {
  if (!query.trim()) return teams;
  const numOf = (t: Team) => {
    const n = Number(t.teamNumber);
    return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n;
  };
  return teams
    .map((team) => ({ team, score: scoreTeam(team, query) }))
    .filter((x): x is { team: Team; score: number } => x.score != null)
    .sort((a, b) => b.score - a.score || numOf(a.team) - numOf(b.team))
    .map((x) => x.team);
}

/** Filter + rank users by fuzzy match across display name + email. */
export function searchUsers(users: User[], query: string): User[] {
  if (!query.trim()) return users;
  return users
    .map((user) => {
      const a = fuzzyScore(query, user.displayName ?? '');
      const b = fuzzyScore(query, user.email ?? '');
      const score = Math.max(a ?? -Infinity, b ?? -Infinity);
      return { user, score };
    })
    .filter((x) => x.score > -Infinity)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.user);
}
