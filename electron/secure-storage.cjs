function requireSecureStorage(storage, platform = process.platform) {
  if (platform === 'linux' && ['basic_text', 'unknown', undefined].includes(storage?.getSelectedStorageBackend?.())) {
    throw new Error('Secure account storage is unavailable. Unlock or configure your desktop keyring to save credentials.');
  }
  if (!storage?.isEncryptionAvailable()) throw new Error('Secure account storage is unavailable. Unlock your system keychain and try again.');
}

module.exports = { requireSecureStorage };
