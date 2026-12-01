const { lstatSync } = require('node:fs');
const path = require('node:path');

function samePath(a, b) {
  if (!a || !b) return false;
  const left = path.resolve(a), right = path.resolve(b);
  if (left === right) return true;
  if (process.platform === 'win32') return left.toLowerCase() === right.toLowerCase();
  // Finder can send decomposed Unicode for a filename originally selected in
  // composed form. Confirm identity on the volume, which may be case-sensitive.
  if (process.platform !== 'darwin' || left.normalize('NFC').toLowerCase() !== right.normalize('NFC').toLowerCase()) return false;
  try {
    const first = lstatSync(left, { bigint: true }), second = lstatSync(right, { bigint: true });
    return first.dev === second.dev && first.ino === second.ino;
  } catch { return false; }
}

module.exports = { samePath };
