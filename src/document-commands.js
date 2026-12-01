import { availableSettingsSections } from './settings-catalog.js';

// Each pair carries the label shown to the writer and the existing editor
// command. Electron uses the same insertion groups as the searchable drawer.
export const insertGroups = [
  { items: [['Add chapter', 'add-chapter'], ['Split chapter at cursor', 'split-chapter']] },
  { items: [['Image…', 'insert-image'], ['Table…', 'insert-table'], ['Link…', 'edit-link'], ['Comment…', 'add-comment']] },
  { items: [['Page break', 'page-break'], ['Tab character', 'insert-tab']] },
  { label: 'Footnotes and endnotes', items: [['Insert footnote…', 'insert-footnote'], ['Insert endnote…', 'insert-endnote'], ['Manage document notes…', 'document-notes']] }
];

export function writingMenuGroups(web) {
  return [
    ['File', [
      ...(web ? [['Document library', 'library']] : [['Recent projects…', 'recent']]),
      ['New manuscript', 'new'], [web ? 'Import document…' : 'Open document…', 'open'], ['Save', 'save'],
      ['Save a copy…', 'save-copy'], ['Export…', 'export'], ['Print / PDF…', 'print'], ['Page setup…', 'page-setup'],
      ['Rename manuscript…', 'rename-manuscript'], ['Document templates…', 'templates']
    ]],
    ['Edit', [
      ['Undo', 'undo'], ['Redo', 'redo'], ['Find and replace…', 'find'], ['Go to paragraph…', 'go-paragraph'],
      ['Select all', 'select-all'], ['Paragraph layout…', 'paragraph-layout'], ['Named styles…', 'named-styles'],
      ['Change case…', 'case-menu'], ['Copy formatting', 'copy-format'], ['Paste formatting', 'paste-format'], ['Clear formatting', 'clear-format']
    ]],
    ['Insert', insertGroups.flatMap(group => group.items)],
    ['View', [
      ['Chapters and bookmarks', 'toggle-outline'], ['References', 'references-panel'], ['Notes and voice', 'notes-panel'],
      ['Comments', 'comments'], ['Writing assistant', 'toggle-assistant'], ['Revision history', 'history'],
      ['Focus mode', 'focus'], ['Page divisions', 'page-view'], ['Paragraph numbers', 'toggle-paragraph-numbers'],
      ['Page numbers', 'toggle-page-numbers'], ['Line numbers', 'toggle-row-numbers'],
      ...(web ? [['Formatting toolbar', 'formatting-toolbar']] : [])
    ]],
    ['Tools', [
      ['AI suggestion', 'complete'], ['Correct selection', 'correct'], ['Rephrase or translate selection', 'rewrite'],
      ['Proofread…', 'proofread'], ['Local grammar review…', 'local-grammar'], ['Personal dictionary…', 'personal-dictionary'],
      ['Thesaurus…', 'thesaurus'], ['Record changes', 'toggle-tracking'], ['Review changes…', 'review-changes'],
      ['Save checkpoint…', 'snapshot'], ['Word count and statistics…', 'statistics'], ['Image properties…', 'image-properties']
    ]],
    ['Settings', availableSettingsSections(web).map(({ label, id }) => [label, 'settings-' + id])],
    ['Help', [
      ...(!web ? [['Set up AI…', 'setup'], ['Writing tutorial…', 'tutorial'], ['About WRAITER', 'about']] : []),
      ['Privacy and AI data…', 'privacy'], ['Report an AI concern…', 'report-ai']
    ]]
  ];
}

export function matchingCommands(groups, query) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return groups.flatMap(([group, items]) => items
    .filter(([label, id]) => terms.every(term => (group + ' ' + label + ' ' + id.replaceAll('-', ' ')).toLowerCase().includes(term)))
    .map(([label, id]) => ({ group, label, id })));
}
