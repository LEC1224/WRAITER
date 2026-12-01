// Independent office-reader validation. No author manuscripts are opened.
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { launchBrowser } = require('./browser-launch.cjs');
const { findLibreOffice, serveOfficeFixture } = require('./office-reader.cjs');

(async () => {
  const office = findLibreOffice();
  const python = process.env.WRAITER_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  assert.equal(spawnSync(python, ['-c', 'import fitz'], { windowsHide: true }).status, 0, 'Install PyMuPDF in the test Python or set WRAITER_TEST_PYTHON to a Python with PyMuPDF.');
  const runFont = process.platform === 'win32' ? 'Arial' : 'Liberation Sans';
  const root = path.resolve(__dirname, '..'), output = path.join(root, 'test-output', `office-interop-${Date.now()}`);
  await fs.mkdir(output, { recursive: true });
  const server = await serveOfficeFixture();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.goto(server.url);
    const files = await page.evaluate(async runFont => {
      const { exportPayload } = await import('/src/io.js'), { newProject, paragraph } = await import('/src/document.js'), { extensions } = await import('/src/Editor.jsx');
      const project = newProject(); project.title = 'PRIVATE APP TITLE'; project.notes = 'PRIVATE NOTES'; project.documentStyle = { fontFamily: 'Cambria', fontSize: 12, lineHeight: 1.5 }; project.language = 'sv-SE';
      const canvas = document.createElement('canvas'); canvas.width = 40; canvas.height = 80; canvas.getContext('2d').fillRect(0, 0, 40, 80);
      project.chapters = [{ id: 'first', title: 'PRIVATE CHAPTER TITLE', status: 'Draft', content: { type: 'doc', content: [
        paragraph('A visible opening paragraph. Så börjar det.'), paragraph(''),
        { type: 'paragraph', content: [{ type: 'text', text: 'A bold passage in ' + runFont + '.', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { fontFamily: runFont, fontSize: '16pt', color: '#334455' } }] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph('First numbered item')] }, { type: 'listItem', content: [paragraph('Second numbered item')] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 2, rowspan: 1 }, content: [paragraph('A merged header')] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph('Left cell')] }, { type: 'tableCell', content: [paragraph('Right cell')] }] }] },
        { type: 'image', attrs: { src: canvas.toDataURL('image/png'), alt: 'Synthetic rectangle' } }, { ...paragraph('The final visible paragraph.'), attrs: { pageBreakBefore: true } }
      ] } }];
      return Promise.all(['odt', 'docx'].map(async format => ({ format, bytes: Array.from((await exportPayload(project, format, extensions, { nativeSave: true })).data) })));
    }, runFont);
    for (const file of files) await fs.writeFile(path.join(output, `native-${file.format}.${file.format}`), Buffer.from(file.bytes));
    const profile = pathToFileURL(path.join(output, 'office-profile')).href;
    const converted = spawnSync(office, [`-env:UserInstallation=${profile}`, '--headless', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', output, ...files.map(file => path.join(output, `native-${file.format}.${file.format}`))], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert(converted.status === 0, `LibreOffice could not open generated office files: ${converted.stderr || converted.error || converted.stdout}`);
    for (const file of files) {
      const pdf = path.join(output, `native-${file.format}.pdf`); await fs.access(pdf);
      const extracted = spawnSync(python, ['-c', 'import fitz,json,sys; d=fitz.open(sys.argv[1]); d[0].get_pixmap(matrix=fitz.Matrix(1.1,1.1)).save(sys.argv[2]); print(json.dumps({"text":"\\n".join(p.get_text() for p in d),"pages":len(d),"pageTexts":[p.get_text() for p in d],"fonts":[font[3] for p in d for font in p.get_fonts()]}))', pdf, path.join(output, `native-${file.format}.png`)], { encoding: 'utf8', windowsHide: true });
      assert(extracted.status === 0, 'PyMuPDF is required to inspect independent office rendering');
      const actual = JSON.parse(extracted.stdout);
      for (const text of ['A visible opening paragraph.', 'Så börjar det.', 'A bold passage in ' + runFont + '.', 'First numbered item', 'Second numbered item', 'A merged header', 'Left cell', 'Right cell', 'The final visible paragraph.']) assert(actual.text.includes(text), `${file.format} lost visible content in independent office rendering: ${text}`);
      assert(actual.pages === 2 && !actual.pageTexts[0].includes('The final visible paragraph.') && actual.pageTexts[1].includes('The final visible paragraph.'), `${file.format} lost the explicit page break`);
      assert(!actual.text.includes('PRIVATE'), `${file.format} inserted app metadata into visible document`);
      assert(actual.fonts.some(name => name.toLowerCase().replaceAll(' ', '').includes(runFont.toLowerCase().replaceAll(' ', ''))), `${file.format} lost individual run font in office rendering`);
      console.log(`PASS LibreOffice opens ${file.format.toUpperCase()} with native wording, lists, merged table, image and ${runFont} formatting; ${actual.pages} page(s)`);
    }
    console.log(`PASS Independent office-rendered fixtures: ${output}`);
  } finally { await browser?.close(); await server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
