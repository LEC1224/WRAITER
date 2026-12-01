const standard = {
  complete: 'Tab', accept: 'Tab', acceptCharacter: 'ArrowRight', acceptWord: 'Ctrl+ArrowRight', dismiss: 'Escape',
  toggleAI: 'Ctrl+Shift+Space', toggleContinuous: 'Ctrl+Alt+Space', correct: 'Ctrl+Alt+G', rewrite: 'Ctrl+Alt+R',
  save: 'Ctrl+S', saveCopy: 'Ctrl+Shift+S', open: 'Ctrl+O', new: 'Ctrl+N', find: 'Ctrl+F', replace: 'Ctrl+H', findNext: 'F3', findPrevious: 'Shift+F3', goParagraph: 'Ctrl+G', insertLink: 'Ctrl+K', zoomIn: 'Ctrl+=', zoomOut: 'Ctrl+-', zoomReset: 'Ctrl+0', preferences: 'Ctrl+,', commands: 'Ctrl+Shift+P', focus: 'F11', snapshot: 'Ctrl+Alt+S', pageBreak: 'Ctrl+Enter', closeTab: 'Ctrl+W', nextTab: 'Ctrl+Tab', previousTab: 'Ctrl+Shift+Tab'
};

export function defaultHotkeys(mac) {
  const keys = { ...standard };
  if (!mac) return keys;
  for (const [command, binding] of Object.entries(keys)) {
    if (!binding.startsWith('Ctrl+')) continue;
    const tokens = binding.slice(5).split('+');
    const key = tokens.pop();
    // Key capture stores Meta after Alt and Shift.
    keys[command] = [...tokens, 'Meta', key].join('+');
  }
  return { ...keys, acceptWord: 'Alt+ArrowRight', nextTab: 'Ctrl+Tab', previousTab: 'Ctrl+Shift+Tab',
    replace: 'Alt+Meta+F', findNext: 'Meta+G', findPrevious: 'Shift+Meta+G', goParagraph: 'Ctrl+G' };
}
