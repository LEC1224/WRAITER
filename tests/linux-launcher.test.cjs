const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('AppImage preserves file arguments and gives installation help on restricted systems', { skip: process.platform === 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wraiter launcher-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const executable = (name, script) => fs.writeFile(path.join(dir, name), '#!/bin/sh\n' + script, { mode: 0o755 });
  await executable('unshare', 'exit "$TEST_NAMESPACE"');
  await executable('wraiter', 'printf "%s\\n" "$@"; touch "$APPDIR/ran"; exit "$TEST_STATUS"');
  await executable('date', 'if [ -f "$APPDIR/ran" ]; then echo "$TEST_END"; else echo 100; fi');
  const files = ['/tmp/Åsa & 100%.wraiter', '/tmp/Chapter two.odt'];
  async function launch(namespace, status, seconds) {
    await fs.rm(path.join(dir, 'ran'), { force: true });
    const result = spawnSync('/bin/sh', [path.resolve(__dirname, '../build/linux/AppRun'), ...files], {
      encoding: 'utf8', env: { ...process.env, APPDIR: dir, PATH: dir + ':' + process.env.PATH,
        DISPLAY: '', WAYLAND_DISPLAY: '', TEST_NAMESPACE: String(namespace), TEST_STATUS: String(status), TEST_END: String(100 + seconds) }
    });
    assert.equal(result.status, status);
    assert.deepEqual(result.stdout.trimEnd().split('\n'), files);
    return result.stderr;
  }
  assert.equal(await launch(0, 0, 1), '');
  assert.equal(await launch(1, 0, 1), '');
  assert.match(await launch(1, 133, 1), /\.deb package/);
  assert.equal(await launch(1, 1, 60), '');
});
