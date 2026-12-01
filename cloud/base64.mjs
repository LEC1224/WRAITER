const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Check the standard padded encoding without allocating a decoded or re-encoded
// copy. AES envelopes have an exact nonce size and bounded ciphertext sizes.
export function canonicalBase64Length(value, minimum = 1, maximum = Infinity) {
  if (typeof value !== 'string' || !value.length || value.length % 4 ||
      value.length > Math.ceil(maximum / 3) * 4 || value.length < Math.ceil(minimum / 3) * 4) return -1;
  const padding = value.endsWith('==') ? 2 : Number(value.endsWith('='));
  const bytes = value.length / 4 * 3 - padding;
  if (bytes < minimum || bytes > maximum || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return -1;
  if (padding && (alphabet.indexOf(value.at(-padding - 1)) & (padding === 2 ? 15 : 3))) return -1;
  return bytes;
}
