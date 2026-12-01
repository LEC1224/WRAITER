import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';

const source = fileURLToPath(new URL('../docs/PRIVACY.md', import.meta.url));
const policyModule = 'virtual:wraiter-privacy-policy';

// Only the checked-in policy is compiled. Raw HTML is disabled and MarkdownIt
// checks link schemes. Author-supplied documents retain their runtime sanitizer.
export default function privacyPolicy() {
  return {
    name: 'wraiter-privacy-policy',
    resolveId(id) { if (id === policyModule) return '\0' + id; },
    async load(id) {
      if (id !== '\0' + policyModule) return;
      this.addWatchFile(source);
      const markdown = await readFile(source, 'utf8');
      const html = new MarkdownIt({ html: false, linkify: false }).render(markdown);
      return 'export default ' + JSON.stringify(html);
    }
  };
}
