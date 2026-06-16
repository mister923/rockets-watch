import { DEFAULT_PARSE_MODEL, parseCommand } from './openai.mjs';
import { getEnv } from './loadEnv.mjs';
import { processVoiceCommand } from './voicePipeline.mjs';

const snapshot = {
  teams: [
    { id: 't12', teamNumber: 12, teamName: 'Team 12' },
    { id: 't20', teamNumber: 20, teamName: 'Team 20' },
    { id: 't27', teamNumber: 27, teamName: 'Team 27' },
    { id: 't35', teamNumber: 35, teamName: 'Team 35' },
    { id: 't105', teamNumber: 105, teamName: 'Team 105' },
    { id: 't120', teamNumber: 120, teamName: 'Team 120' },
    { id: 't135', teamNumber: 135, teamName: 'Team 135' },
    { id: 't208', teamNumber: 208, teamName: 'Team 208' },
  ],
  pads: [
    { id: 'pA1', label: 'A1', group: 'solid' },
    { id: 'pA2', label: 'A2', group: 'solid' },
    { id: 'pB2', label: 'B2', group: 'solid' },
    { id: 'pC3', label: 'C3', group: 'solid' },
    { id: 'pD4', label: 'D4', group: 'solid' },
  ],
  assignments: [],
};

const cases = [
  {
    name: 'hyphenated first team plus compact separator',
    transcript: 'Team 1-35 to pad A1-27 to B2.',
    expected: [
      { teamNumber: 135, padLabel: 'A1', status: 'at_pad' },
      { teamNumber: 27, padLabel: 'B2', status: 'at_pad' },
    ],
  },
  {
    name: 'space-split first team',
    transcript: 'Team 1 35 to pad A1 and team 27 to pad B2.',
    expected: [
      { teamNumber: 135, padLabel: 'A1', status: 'at_pad' },
      { teamNumber: 27, padLabel: 'B2', status: 'at_pad' },
    ],
  },
  {
    name: 'pad-first spoken numbers',
    transcript: 'Alpha one team one thirty five and bravo two team twenty seven.',
    expected: [
      { teamNumber: 135, padLabel: 'A1', status: 'at_pad' },
      { teamNumber: 27, padLabel: 'B2', status: 'at_pad' },
    ],
  },
  {
    name: 'hyphenated two-oh-eight',
    transcript: 'Team 2-08 to pad C3.',
    expected: [{ teamNumber: 208, padLabel: 'C3', status: 'at_pad' }],
  },
  {
    name: 'spoken oh',
    transcript: 'Team one oh five to pad A2.',
    expected: [{ teamNumber: 105, padLabel: 'A2', status: 'at_pad' }],
  },
  {
    name: 'one-twenty versus twenty',
    transcript: 'Team 1-20 to pad D4.',
    expected: [{ teamNumber: 120, padLabel: 'D4', status: 'at_pad' }],
  },
  {
    name: 'short team stays short',
    transcript: 'Team 12 to pad A1.',
    expected: [{ teamNumber: 12, padLabel: 'A1', status: 'at_pad' }],
  },
];

function parseModels() {
  const arg = process.argv.find((x) => x.startsWith('--models='));
  const raw = arg ? arg.slice('--models='.length) : getEnv('VOICE_EVAL_MODELS');
  const models = raw
    ? raw.split(',').map((x) => x.trim()).filter(Boolean)
    : [getEnv('OPENAI_PARSE_MODEL') || DEFAULT_PARSE_MODEL, getEnv('VOICE_EVAL_ALT_MODEL') || 'gpt-5.5'];
  return [...new Set(models)];
}

function compact(actions) {
  return actions.map((a) => ({ teamNumber: a.teamNumber, padLabel: a.padLabel, status: a.status }));
}

function sameActions(actual, expected) {
  return JSON.stringify(compact(actual)) === JSON.stringify(expected);
}

const apiKey = getEnv('OPENAI_KEY') || getEnv('OPENAI_API_KEY');
if (!apiKey) {
  console.error('OPENAI_KEY/OPENAI_API_KEY is required for live voice prompt evals.');
  process.exit(2);
}

let failures = 0;
for (const model of parseModels()) {
  console.log(`\nModel: ${model}`);
  for (const c of cases) {
    try {
      const record = await processVoiceCommand({
        fields: { transcript: c.transcript, operator_role: 'livestream' },
        snapshot,
        openai: { apiKey, parseModel: model, parse: parseCommand },
      });
      const ok = sameActions(record.actions, c.expected);
      console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: ${record.summary}`);
      if (!ok) {
        failures += 1;
        console.log(`  transcript: ${c.transcript}`);
        console.log(`  expected:   ${JSON.stringify(c.expected)}`);
        console.log(`  actual:     ${JSON.stringify(compact(record.actions))}`);
        if (record.parse?.uncertainties?.length) console.log(`  notes:      ${record.parse.uncertainties.join('; ')}`);
      }
    } catch (e) {
      failures += 1;
      console.log(`ERROR ${c.name}: ${(e && e.message) || e}`);
    }
  }
}

if (failures > 0) {
  console.error(`\nvoice prompt eval failed: ${failures} failure(s)`);
  process.exit(1);
}

console.log('\nvoice prompt eval: ok');
