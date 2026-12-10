'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { URL, URLSearchParams } = require('node:url');

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const project = process.env.CLOUDFLARE_PAGES_PROJECT || 'md-editor-web';
if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in this terminal first.');
  process.exit(1);
}
const state = crypto.randomBytes(24).toString('hex');
const redirectUri = 'http://localhost:8769/callback';
let completed = false;
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, redirectUri);
  if (url.pathname !== '/callback' || url.searchParams.get('state') !== state || !url.searchParams.get('code')) {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Invalid authorization response.');
    return;
  }
  if (completed) { response.writeHead(409).end(); return; }
  completed = true;
  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: url.searchParams.get('code'), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.refresh_token) throw new Error('Google did not return a refresh token. Revoke the old grant, then retry with consent.');
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Authorization complete. You may close this tab.');
    await putSecret('GOOGLE_CLIENT_ID', clientId);
    await putSecret('GOOGLE_CLIENT_SECRET', clientSecret);
    await putSecret('GOOGLE_REFRESH_TOKEN', tokenData.refresh_token);
    server.close(() => { console.log('Drive credentials were saved as Pages secrets. No token was printed.'); });
  } catch (error) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Could not save authorization. Check the terminal for a generic error.');
    server.close(() => { console.error(error.message); process.exitCode = 1; });
  }
});
server.listen(8769, '127.0.0.1', () => {
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state }).toString();
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', authUrl.href] : [authUrl.href];
  const child = spawn(opener, args, { stdio: 'ignore', detached: true }); child.on('error', () => console.error('Could not open a browser. Open the OAuth authorization page from the configured client instead.'));
  console.log('Waiting for Google authorization in the browser. The callback is local and credentials will be piped to Wrangler.');
});
server.on('error', error => { console.error(`Local callback server failed: ${error.message}`); process.exit(1); });
function putSecret(name, value) {
  return new Promise((resolve, reject) => {
    const child = spawn('wrangler', ['pages', 'secret', 'put', name, '--project-name', project], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => reject(new Error('Wrangler is unavailable. Install and authenticate Wrangler before running this script.')));
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Wrangler could not save ${name}.`)));
    child.stdin.end(value);
  });
}
