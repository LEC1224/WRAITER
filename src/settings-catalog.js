// The same section IDs are used by desktop menu commands, web and deep links.
export const settingsSections = [
  { id: 'general', label: 'General', group: 'Workspace' },
  { id: 'appearance', label: 'Appearance', group: 'Workspace' },
  { id: 'hotkeys', label: 'Shortcuts', group: 'Workspace' },
  { id: 'typing', label: 'Typing', group: 'Writing' },
  { id: 'grammar', label: 'Spelling and grammar', group: 'Writing' },
  { id: 'language', label: 'Languages', group: 'Writing' },
  { id: 'ai', label: 'Writing AI', group: 'AI' },
  { id: 'connections', label: 'Connections', group: 'AI' },
  { id: 'local', label: 'Local models', group: 'AI', desktop: true },
  { id: 'logging', label: 'Logging', group: 'Advanced', desktop: true }
];

const entries = [
  ['general', 'startup', 'When WRAITER starts', 'startup launch restore open project tabs recent unnamed drafts', 'desktop'],
  ['general', 'goal', 'Session word target', 'daily goal count'],
  ['appearance', 'theme', 'Interface theme', 'light dark high contrast colours colors'],
  ['appearance', 'zoom', 'Document zoom', 'magnification scale size'],
  ['appearance', 'measure', 'Text column width', 'measure page margins'],
  ['appearance', 'pageMode', 'Document view', 'continuous divided pages breaks'],
  ['appearance', 'showFormattingMarks', 'Formatting marks', 'show spaces tabs paragraph symbols invisible whitespace'],
  ['typing', 'smartPunctuation', 'Smart punctuation', 'quotes em dashes ellipses autocorrect'],
  ['typing', 'substitutions', 'Text substitutions', 'expansion abbreviation trigger replacement autocorrect'],
  ['grammar', 'spellcheck', 'Underline spelling mistakes', 'spellcheck misspelled words'],
  ['grammar', 'localGrammar', 'Local grammar hints', 'offline English Swedish agreement punctuation'],
  ['grammar', 'englishGrammarPack', 'Enhanced English grammar', 'download offline model sentence context browser storage', 'web'],
  ['grammar', 'dictionary', 'Personal dictionary', 'ignore allow exceptions add words spelling'],
  ['grammar', 'aiGrammar', 'AI grammar hints', 'proofreading inline underlines model'],
  ['language', 'language', 'Default document language', 'spelling locale English Swedish new manuscript'],
  ['language', 'nativeLanguage', 'Native language', 'selection translate translation'],
  ['ai', 'enabled', 'Enable AI writing assistance', 'turn on off suggestions'],
  ['ai', 'continuous', 'Automatic suggestions', 'pause continuous autocomplete'],
  ['ai', 'translationSuggestions', 'Translation suggestions', 'alternatives number'],
  ['ai', 'correctionSuggestions', 'Correction suggestions', 'alternatives number spelling'],
  ['ai', 'rephraseSuggestions', 'Rephrasing suggestions', 'alternatives rewrite number'],
  ['ai', 'predictionWords', 'Suggestion length', 'words completion continuation'],
  ['ai', 'contextWords', 'Context budget', 'words manuscript prompt limit'],
  ['ai', 'tokenCap', 'Maximum output tokens', 'limit cap budget'],
  ['ai', 'temperature', 'Temperature', 'sampling model variability'],
  ['ai', 'allowReasoning', 'Model reasoning', 'thinking effort'],
  ['ai', 'ollamaMode', 'Ollama completion mode', 'local runtime', 'desktop'],
  ['connections', 'profiles', 'Task connections and models', 'API key address account provider OpenAI Claude Codex Ollama proofreading autocomplete project assistant checkpoint'],
  ['connections', 'visibility', 'Model visibility', 'advanced hidden show model list'],
  ['hotkeys', 'shortcuts', 'Keyboard shortcuts', 'hotkeys key bindings reset save open find'],
  ['local', 'localLibrary', 'Manage local models', 'engine install download import GGUF Ollama GPU CPU memory storage folder'],
  ['logging', 'logCleanupEnabled', 'Clean up old logs', 'activity diagnostics error logs retention remove'],
  ['logging', 'logRetentionMonths', 'Log retention', 'months cleanup'],
  ['logging', 'logFolder', 'Open log folder', 'activity diagnostic files path'],
  ['logging', 'logNativeCrashDumps', 'Native crash dumps', 'diagnostics collect reports memory restart']
];

export function availableSettingsSections(web) {
  return settingsSections.filter(section => !web || !section.desktop);
}

const normalize = value => String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function searchSettings(query, web = false) {
  const phrase = normalize(query);
  if (!phrase) return [];
  const terms = phrase.split(/\s+/);
  const available = new Map(availableSettingsSections(web).map(section => [section.id, section]));
  const matches = [];
  for (const [sectionId, id, label, aliases, platform] of entries) {
    const section = available.get(sectionId);
    if (!section || (platform && platform !== (web ? 'web' : 'desktop'))) continue;
    const title = normalize(label);
    const haystack = normalize([label, section.label, aliases].join(' '));
    if (!terms.every(term => haystack.includes(term))) continue;
    const rank = title === phrase ? 0 : title.startsWith(phrase) ? 1 : title.includes(phrase) ? 2 : 3;
    matches.push({ section, id, label, rank });
  }
  return matches.sort((a, b) => a.rank - b.rank);
}
