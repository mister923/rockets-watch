/**
 * Quick sanity checks for the fuzzy matcher. Run:
 *   node --experimental-strip-types src/lib/fuzzy.test.ts
 */
import assert from 'node:assert';
import { fuzzyScore, scoreTeam, searchTeams } from './fuzzy.ts';
import type { Team } from '../eventData/types.ts';

const team = (teamNumber: string, teamName: string, universityName: string): Team =>
  ({ id: `t-${teamNumber}`, teamNumber, teamName, universityName } as Team);

const teams: Team[] = [
  team('42', 'Skyward Ascent', 'University of Colorado Boulder'),
  team('7', 'Red Vector', 'Texas A&M University'),
  team('113', 'Apogee Dynamics', 'Colorado School of Mines'),
  team('88', 'Blue Origin Club', 'MIT'),
  team('5', 'Cardinal Rocketry', 'Stanford University'),
];

let passed = 0;
const ok = (cond: boolean, msg: string) => {
  assert.ok(cond, msg);
  passed++;
};

// Empty query is neutral (matches everything, no reordering).
ok(fuzzyScore('', 'anything') === 0, 'empty query scores 0');
ok(searchTeams(teams, '').length === teams.length, 'empty query returns all teams');
ok(searchTeams(teams, '   ').length === teams.length, 'whitespace query returns all teams');

// No match returns null.
ok(fuzzyScore('zzzz', 'Skyward') === null, 'no match returns null');

// Exact substring beats subsequence.
const sub = fuzzyScore('sky', 'Skyward')!;
const seq = fuzzyScore('syd', 'Skyward')!;
ok(sub !== null && seq !== null && sub > seq, 'substring outranks subsequence');

// Search by team number.
ok(searchTeams(teams, '42')[0].teamName === 'Skyward Ascent', 'finds by team number 42');
ok(searchTeams(teams, '#7')[0].teamName === 'Red Vector', 'finds by #7');

// Search by team name.
ok(searchTeams(teams, 'skyward')[0].teamNumber === '42', 'finds by team name');
ok(searchTeams(teams, 'cardinal')[0].teamNumber === '5', 'finds by partial team name');

// Search by university.
const colo = searchTeams(teams, 'colorado').map((t) => t.teamNumber);
ok(colo.includes('42') && colo.includes('113'), 'finds both Colorado schools');

// Cross-field combined query ("number + name").
ok(searchTeams(teams, '42 sky')[0].teamNumber === '42', 'matches across number + name');

// Fuzzy/typo-ish subsequence still finds the team.
ok(searchTeams(teams, 'apoge')[0].teamName === 'Apogee Dynamics', 'subsequence finds Apogee');

// Team name match ranks above university-only match for the same token.
const vector = searchTeams(teams, 'vector');
ok(vector[0].teamName === 'Red Vector', 'team-name hit ranks first');

// scoreTeam returns null when nothing matches.
ok(scoreTeam(teams[0], 'qqqq') === null, 'scoreTeam null on no match');

console.log(`✓ all ${passed} fuzzy assertions passed`);
