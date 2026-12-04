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

export const typingReplacements = [
  { id: 'smartQuotes', label: 'Smart quotes', example: `"It's time" becomes “It’s time”.`, aliases: 'curly quotation marks apostrophes' },
  { id: 'smartEllipses', label: 'Ellipses', example: 'Three periods (...) become an ellipsis (…).', aliases: 'dots' },
  { id: 'smartEmDashes', label: 'Em dashes', example: 'Three hyphens (---) become an em dash (—).', aliases: 'emdash' },
  { id: 'smartEnDashes', label: 'En dashes', example: 'Two hyphens (--) become an en dash (–).', aliases: 'endash ranges' },
  { id: 'smartFractions', label: 'Common fractions', example: 'Type 1/2, 1/4 or 3/4 on its own, then press Space for ½, ¼ or ¾.', aliases: 'half quarter quarters' }
];

export const typingReplacementDefaults = Object.fromEntries(typingReplacements.map(({ id }) => [id, false]));

export function migrateSmartPunctuation(settings) {
  if (!Object.hasOwn(settings, 'smartPunctuation')) return settings;
  const { smartPunctuation, ...individual } = settings;
  return { smartQuotes: smartPunctuation, smartEllipses: smartPunctuation, smartEmDashes: smartPunctuation, ...individual };
}

const entries = [
  ['general', 'startup', 'When WRAITER starts', 'startup launch restore open project tabs recent unnamed drafts', 'desktop'],
  ['general', 'goal', 'Session word target', 'daily goal count'],
  ['appearance', 'theme', 'Interface theme', 'light dark high contrast colours colors'],
  ['appearance', 'zoom', 'Document zoom', 'magnification scale size'],
  ['appearance', 'measure', 'Text column width', 'measure page margins'],
  ['appearance', 'pageMode', 'Document view', 'continuous divided pages breaks'],
  ['appearance', 'showFormattingMarks', 'Formatting marks', 'show spaces tabs paragraph symbols invisible whitespace'],
  ...typingReplacements.map(({ id, label, example, aliases }) => ['typing', id, label, `smart punctuation autoformat autocorrect replace as you type ${example} ${aliases}`]),
  ['typing', 'substitutions', 'Text substitutions', 'expansion abbreviation trigger replacement autocorrect'],
  ['grammar', 'spellcheck', 'Underline spelling mistakes', 'spellcheck misspelled words'],
  ['grammar', 'localGrammar', 'Local grammar hints', 'offline English Swedish agreement punctuation'],
  ['grammar', 'englishGrammarPack', 'Enhanced English grammar', 'download offline model sentence context browser storage', 'web'],
  ['grammar', 'dictionary', 'Personal dictionary', 'ignore allow exceptions add words spelling'],
  ['grammar', 'aiGrammar', 'AI grammar hints', 'proofreading inline underlines model'],
  ['grammar', 'aiGrammarLevel', 'AI grammar sensitivity', 'aggressiveness strictness inline hints freedom writing leasured normal strict locked names abbreviations'],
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

export const numericSettings = {
  goal: { label: 'Session word target', min: 0, max: 1000000 },
  zoom: { label: 'Document zoom (%)', min: 50, max: 200, step: 5 },
  measure: { label: 'Text column width (px)', min: 400, max: 1600, step: 20 },
  translationSuggestions: { label: 'Translation suggestions', min: 1, max: 8, integer: true },
  correctionSuggestions: { label: 'Correction suggestions', min: 1, max: 8, integer: true },
  rephraseSuggestions: { label: 'Rephrasing suggestions', min: 1, max: 8, integer: true },
  predictionWords: { label: 'Suggestion length (words)', min: 1, max: 500 },
  contextWords: { label: 'Context budget (words)', min: 50, max: 16000, step: 50 },
  tokenCap: { label: 'Maximum output tokens', min: 64, max: 32768, step: 64 },
  temperature: { label: 'Temperature', min: 0, max: 2, step: 0.05 },
  logRetentionMonths: { label: 'Keep logs for (months)', min: 1, max: 24, integer: true }
};

export function numberIssue(name, value) {
  const { label, min, max, integer } = numericSettings[name];
  if (Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value))) return null;
  const section = entries.find(([, id]) => id === name)[0];
  const range = min.toLocaleString('en-US') + ' to ' + max.toLocaleString('en-US');
  return { section, message: label + ' must be ' + (integer ? 'a whole number' : 'a number') + ' from ' + range + '.' };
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
