const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function findLibreOffice() {
  const override = process.env.WRAITER_TEST_LIBREOFFICE || process.env.WRAITER_LIBREOFFICE;
  const candidates = override ? [override] : ['libreoffice', 'soffice'];
  if (!override && process.platform === 'win32') {
    candidates.unshift(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'LibreOffice/program/soffice.com'));
  } else if (!override && process.platform === 'darwin') {
    candidates.unshift(...['/Applications', path.join(os.homedir(), 'Applications')].map(dir => path.join(dir, 'LibreOffice.app/Contents/MacOS/soffice')));
  }
  const executable = candidates.find(command => spawnSync(command, ['--version'], { windowsHide: true, timeout: 10000 }).status === 0);
  if (!executable) throw new Error('Install LibreOffice or set WRAITER_TEST_LIBREOFFICE to its executable to run the independent export check.');
  return executable;
}

async function serveOfficeFixture() {
  const { createServer } = await import('vite');
  const server = await createServer({ root: path.resolve(__dirname, '..'), appType: 'custom', server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  server.middlewares.use('/__office-tests', async (_request, response, next) => {
    try {
      const html = await server.transformIndexHtml('/__office-tests', '<!doctype html><meta charset="utf-8"><title>Office codec tests</title>');
      response.setHeader('Content-Type', 'text/html');
      response.end(html);
    } catch (error) { next(error); }
  });
  await server.listen();
  return { url: `http://127.0.0.1:${server.httpServer.address().port}/__office-tests`, close: () => server.close() };
}

module.exports = { findLibreOffice, serveOfficeFixture };
