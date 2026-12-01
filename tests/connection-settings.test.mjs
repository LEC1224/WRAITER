import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialChanges, settingsDraftChanges } from '../src/connection-settings.js';

test('one save resolves credential edits against their task connections', () => {
  const slots = { continue: 'A', chat: 'A', rewrite: 'B' };
  const resolve = task => slots[task || 'continue'];
  assert.deepEqual([...credentialChanges({ apiKey: ' fixture ' }, resolve)], [['A', 'fixture']]);
  assert.deepEqual([...credentialChanges({ credentialEdits: [
    { task: 'continue', apiKey: 'fixture' }, { task: 'chat', apiKey: 'fixture' }, { task: 'rewrite', clearKey: true }
  ] }, resolve)], [['A', 'fixture'], ['B', '']]);
  for (const payload of [
    { credentialEdits: [{ task: 'chat', clearKey: true }, { task: 'continue', apiKey: 'fixture' }] },
    { credentialEdits: [{ task: 'unknown', apiKey: 'fixture' }] },
    { credentialEdits: ['fixture'] }, { credentialEdits: [], apiKey: 'fixture' }
  ]) assert.throws(() => credentialChanges(payload, resolve));
});

test('draft saves retain unrelated concurrent settings and legacy inherited task connections', () => {
  const legacy = { provider: 'openai', model: 'old' }, updated = { provider: 'compatible', model: 'new' };
  const before = { tutorialComplete: false, zoom: 100, taskProfiles: { continue: legacy, chat: legacy, correct: legacy } };
  assert.deepEqual(settingsDraftChanges(before, { ...before, zoom: 150 }), { zoom: 150 });
  const after = { ...before, taskProfiles: { ...before.taskProfiles, continue: updated } };
  assert.deepEqual(settingsDraftChanges(before, after, { chat: { provider: 'local' } }),
    { ...updated, taskProfiles: { continue: updated, correct: legacy } });
  assert.deepEqual(settingsDraftChanges(after, after), {});
});
