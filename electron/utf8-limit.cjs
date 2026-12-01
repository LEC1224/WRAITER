// A UTF-16 code unit contributes between one and three bytes to UTF-8.
// Most manuscripts and agent responses can be accepted without scanning them.
function exceedsUtf8Limit(text, limit) {
  if (text.length > limit) return true;
  if (text.length * 3 <= limit) return false;
  if (typeof globalThis.Buffer?.byteLength === 'function') return globalThis.Buffer.byteLength(text, 'utf8') > limit;

  let bytes = text.length;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) continue;
    bytes += code < 0x800 ? 1 : 2;
    if (bytes > limit) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index++; // Four bytes for two code units.
    }
  }
  return false;
}

module.exports = { exceedsUtf8Limit };
