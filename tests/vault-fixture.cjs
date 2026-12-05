// These scenarios exercise existing signed-in libraries and their older clients.
async function seedAccountVault(store, userId, password) {
  const { createAccountVault } = await import('../src/cloud-vault.js');
  const { vault } = await createAccountVault(userId, password);
  store.saveVault(userId, { vault, baseRevision: 0 });
}

async function setupPrivateVault(scope, passphrase, remember = true) {
  const option=scope.getByRole('button',{name:'Use a document passphrase',exact:true});
  await Promise.race([option.waitFor(),scope.getByLabel('New document passphrase',{exact:true}).waitFor()]);
  if (await option.isVisible()) await option.click();
  await scope.getByLabel('New document passphrase', { exact: true }).fill(passphrase);
  await scope.getByLabel('Confirm document passphrase', { exact: true }).fill(passphrase);
  await scope.getByLabel('Remember document access on this device').setChecked(remember);
  await scope.getByRole('button', { name: 'Save document passphrase', exact: true }).click();
  const field = scope.getByLabel('Recovery key', { exact: true });
  const recoveryKey = await field.inputValue();
  await scope.getByRole('button', { name: 'I saved my recovery key', exact: true }).click();
  return recoveryKey;
}

module.exports = { seedAccountVault, setupPrivateVault };
