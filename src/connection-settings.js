export const connectionTasks = [
  ['continue', 'Autocomplete'], ['correct', 'Spell correction'], ['rewrite', 'Rephrase / translate'],
  ['proofread', 'Proofreading review'], ['chat', 'Project assistant'], ['checkpoint', 'Version summaries']
];
const taskIds = new Set(connectionTasks.map(([id]) => id));

// Old setup and onboarding clients edit one key. Settings can edit several in
// one save. Resolve aliases against the proposed profiles before changing any key.
export function credentialChanges(update, slotForTask) {
  const batch = update.credentialEdits;
  if (batch !== undefined && (!Array.isArray(batch) || batch.length > taskIds.size ||
      ['apiKey', 'apiKeyTask', 'clearKey'].some(key => key in update))) {
    throw new Error('Invalid connection credential changes.');
  }
  const edits = batch ?? [{ task: update.apiKeyTask, apiKey: update.apiKey, clearKey: update.clearKey }];
  const changes = new Map();
  for (const edit of edits) {
    if (!edit || typeof edit !== 'object' || Array.isArray(edit) ||
        ((batch || edit.task != null) && !taskIds.has(edit.task)) ||
        (edit.apiKey != null && (typeof edit.apiKey !== 'string' || edit.apiKey.length > 16000)) ||
        (edit.clearKey != null && typeof edit.clearKey !== 'boolean')) {
      throw new Error('Invalid connection credential change.');
    }
    const key = edit.apiKey?.trim() || '';
    if (!key && !edit.clearKey) continue;
    const slot = slotForTask(edit.task);
    if (changes.has(slot) && changes.get(slot) !== key) throw new Error('Tasks sharing a connection must use the same API key.');
    changes.set(slot, key);
  }
  return changes;
}

const same = (left, right) => left === right || JSON.stringify(left) === JSON.stringify(right);

export function settingsDraftChanges(before, after, currentProfiles = {}) {
  const changes = {};
  for (const [key, value] of Object.entries(after)) {
    if (key !== 'taskProfiles' && !same(value, before[key])) changes[key] = value;
  }
  const profiles = {};
  for (const [task, profile] of Object.entries(after.taskProfiles)) {
    if (!same(before.taskProfiles[task], profile)) profiles[task] = profile;
  }
  if (profiles.continue) Object.assign(changes, profiles.continue);
  if (Object.keys(profiles).length) {
    // Older preferences store a single connection for every task. Materialize
    // inherited rows when first editing the table so later changes to the
    // top-level autocomplete profile do not redirect the other tasks.
    for (const [task, profile] of Object.entries(after.taskProfiles)) {
      if (!currentProfiles[task] && !profiles[task]) profiles[task] = profile;
    }
    changes.taskProfiles = profiles;
  }
  return changes;
}
