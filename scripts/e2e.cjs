'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 8788);
const baseURL = `http://127.0.0.1:${port}`;
const spec = path.join(root, 'tests/e2e/app.spec.cjs');
const browsers = ['chromium', 'webkit'];

function checkServer() {
  return new Promise(resolve => {
    const request = http.get(`${baseURL}/`, response => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(500, () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

async function waitForServer(server) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`dev server exited with code ${server.exitCode}`);
    if (await checkServer()) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('dev server did not respond within 15 seconds');
}

async function stopServer(server) {
  if (!server || server.exitCode !== null) return;
  server.kill('SIGTERM');
  await new Promise(resolve => {
    const timeout = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 2_000);
    server.once('exit', () => { clearTimeout(timeout); resolve(); });
  });
}

async function main() {
  let server = null;
  let failed = false;
  try {
    if (!(await checkServer())) {
      server = spawn(process.execPath, [path.join(root, 'scripts/dev.cjs')], {
        cwd: root,
        env: { ...process.env, PORT: String(port) },
        stdio: 'inherit'
      });
      await waitForServer(server);
    } else {
      console.log(`Using existing dev server at ${baseURL}`);
    }

    for (const browser of browsers) {
      console.log(`\n=== E2E ${browser} ===`);
      const result = spawn(process.execPath, [spec], {
        cwd: root,
        env: { ...process.env, E2E_BROWSER: browser, E2E_BASE_URL: baseURL },
        stdio: 'inherit'
      });
      const code = await new Promise((resolve, reject) => {
        result.once('error', reject);
        result.once('exit', (exitCode, signal) => resolve(signal ? 1 : (exitCode ?? 1)));
      });
      console.log(`=== ${browser}: ${code === 0 ? 'PASS' : 'FAIL'} ===`);
      if (code !== 0) failed = true;
    }
  } catch (error) {
    console.error(`E2E runner failed: ${error.message}`);
    failed = true;
  } finally {
    await stopServer(server);
  }

  console.log(`\nE2E result: ${failed ? 'FAIL' : 'PASS'} (Chromium + WebKit)`);
  process.exitCode = failed ? 1 : 0;
}

main();
