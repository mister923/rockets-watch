import assert from 'node:assert/strict';
import { parseVoiceCommand, processVoiceCommand } from './voicePipeline.mjs';

const snapshot = {
  teams: [
    { id: 't135', teamNumber: 135, teamName: 'Team 135' },
    { id: 't35', teamNumber: 35, teamName: 'Team 35' },
    { id: 't27', teamNumber: 27, teamName: 'Team 27' },
    { id: 't208', teamNumber: 208, teamName: 'Team 208' },
  ],
  pads: [
    { id: 'pA1', label: 'A1', group: 'solid' },
    { id: 'pA2', label: 'A2', group: 'solid' },
    { id: 'pB2', label: 'B2', group: 'solid' },
    { id: 'pC3', label: 'C3', group: 'solid' },
  ],
  assignments: [],
};

// Spoken pads → labels, for both the numbered hybrids (H1) and the older banks (HA1).
for (const [said, pad, team] of [
  ['team 88 to hybrid pad three', 'H3', 88],
  ['team 88 hybrid 3', 'H3', 88],
  ['team 88 hybrid a one', 'HA1', 88],
  ['team 12 two stage pad four', 'MS4', 12],
  ['team 12 to two-stage 2', 'MS2', 12],
  ['team 12 multistage two', 'MS2', 12],
  ['team 42 to h5', 'H5', 42],
  ['team 7 bank d pad five', 'D5', 7],
]) {
  const got = parseVoiceCommand(said);
  assert.deepEqual([got.padLabel, got.teamNumber], [pad, team], said);
}

function actionShape(record) {
  return record.actions.map((a) => ({ teamNumber: a.teamNumber, padLabel: a.padLabel, status: a.status, decision: a.decision }));
}

{
  const fakeOpenai = {
    apiKey: 'test',
    parseModel: 'fake-model',
    parse: async () => ({
      model: 'fake-model',
      parsed: {
        status: 'parsed',
        intent: 'assign_teams_to_pads',
        assignments: [
          { team_number: 35, pad: 'A1', status: 'at_pad', confidence: 0.96 },
          { team_number: 27, pad: 'B2', status: 'at_pad', confidence: 0.96 },
        ],
        uncertainties: [],
      },
    }),
  };
  const record = await processVoiceCommand({
    fields: { transcript: 'Team 1-35 to pad A1-27 to B2.', operator_role: 'livestream' },
    snapshot,
    openai: fakeOpenai,
  });

  assert.deepEqual(actionShape(record), [
    { teamNumber: 135, padLabel: 'A1', status: 'at_pad', decision: 'auto_commit' },
    { teamNumber: 27, padLabel: 'B2', status: 'at_pad', decision: 'auto_commit' },
  ]);
  assert.equal(record.summary, 'A1 ← #135, B2 ← #27');
  assert.match(record.parse.uncertainties.join(' '), /normalized team "1-35" to #135/);
}

{
  const record = await processVoiceCommand({
    fields: { transcript: 'Team 1-35 to pad A1.', operator_role: 'livestream' },
    snapshot,
    openai: null,
  });

  assert.deepEqual(actionShape(record), [{ teamNumber: 135, padLabel: 'A1', status: 'at_pad', decision: 'auto_commit' }]);
}

{
  const record = await processVoiceCommand({
    fields: { transcript: 'Team 1 35 to pad A2.', operator_role: 'livestream' },
    snapshot,
    openai: null,
  });

  assert.deepEqual(actionShape(record), [{ teamNumber: 135, padLabel: 'A2', status: 'at_pad', decision: 'auto_commit' }]);
}

{
  const record = await processVoiceCommand({
    fields: { transcript: 'Team one thirty five to pad C3.', operator_role: 'livestream' },
    snapshot,
    openai: null,
  });

  assert.deepEqual(actionShape(record), [{ teamNumber: 135, padLabel: 'C3', status: 'at_pad', decision: 'auto_commit' }]);
}

{
  const record = await processVoiceCommand({
    fields: { transcript: 'Team two oh eight to pad C3.', operator_role: 'livestream' },
    snapshot,
    openai: null,
  });

  assert.deepEqual(actionShape(record), [{ teamNumber: 208, padLabel: 'C3', status: 'at_pad', decision: 'auto_commit' }]);
}

console.log('voicePipeline.test.mjs: ok');
