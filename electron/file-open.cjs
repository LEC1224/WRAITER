const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { samePath } = require('./file-path.cjs');

// Electron's development launcher adds the application directory after the exe.
// Explorer supplies ordinary argv entries, with quoting already removed.
function documentArguments(argv, workingDirectory, defaultApp = false) {
  const files = [], seen = new Set();
  for (const argument of argv.slice(defaultApp ? 2 : 1)) {
    if (typeof argument !== 'string' || argument.startsWith('-') || argument.includes('\0')) continue;
    let target = argument.replace(/^"(.*)"$/, '$1');
    if (/^file:\/\//i.test(target)) {
      try { target = fileURLToPath(target); } catch { continue; }
    } else if (/^[a-z][\w+.-]*:\/\//i.test(target)) continue;
    if (target.includes('\0')) continue;
    if (path.extname(target).toLowerCase() !== '.wraiter') continue;
    const absolute = path.resolve(workingDirectory, target);
    const key = process.platform === 'win32' ? absolute.toLowerCase() : absolute;
    if (seen.has(key) || (process.platform === 'darwin' && files.some(file => samePath(file, absolute)))) continue;
    seen.add(key);
    files.push(absolute);
  }
  return files;
}

module.exports = { documentArguments };
