# MD Editor Web

A browser port of [xaceflyer/md-editor](https://github.com/xaceflyer/md-editor) v2.0.0 with live Markdown preview, KaTeX math, and HTML/PDF export.

- Vietnamese and English, selected from browser language and switchable in the toolbar.
- Shared Google Drive storage through same-origin Cloudflare Pages Functions.
- Local File System Access where supported, with download fallback.
- Autosave, local draft recovery, and conflict detection.

## Local development

```sh
npm ci
npm run bundle
npm test
npm run dev
```

`npm run dev` serves `web/` at `http://localhost:8788`. To exercise Pages Functions and response headers locally, install Wrangler and run `npx wrangler pages dev web --port 8788`; configure the required Access and Google variables/secrets in the local Wrangler environment.

## Cloudflare Pages setup

Create a Pages project named `md-editor-web`, connect this repository, set the production branch to `main`, and use:

- Build command: `npm ci && npm run bundle`
- Build output directory: `web`
- Staging branch: `staging`, with the custom domain `staging.md.aistockvn.com`
- Production custom domain: `md.aistockvn.com`

Create Cloudflare Access applications for both custom domains. Use an email allowlist policy, and configure `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `ALLOWED_EMAILS` as Pages environment variables. Apply the same Access policy to any Pages preview hostname that could serve the application. The Functions middleware verifies the Access JWT and repeats the email allowlist check on every `/api/*` request.

The browser sends Drive calls only to `/api/drive` on the app origin. `web/_headers` contains the enforced Content Security Policy. During staging validation, temporarily publish the same policy as `Content-Security-Policy-Report-Only`, inspect the browser's `securitypolicyviolation` events and response reports while exercising file open/save/export, then restore the enforced header. Check that the staging policy produces no editor, API, image, math-font, or CodeMirror violations.

## Shared Drive OAuth configuration

Use the Google account that owns the shared My Drive. Enable Google Drive API and configure the OAuth consent screen as **In production**. Request only `https://www.googleapis.com/auth/drive.file`. The browser never receives a Google token; Pages stores the refresh token and exchanges it server-side. The app can browse files created by this app. Drive files created elsewhere are not visible under `drive.file` unless explicitly granted through a Google Picker flow; Picker is intentionally not part of this architecture.

Create an OAuth client whose authorized redirect URI includes `http://localhost:8769/callback`. On the account owner's trusted machine, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the shell, authenticate Wrangler for the Pages project, then run:

```sh
npm run drive:token
```

The script opens Google's consent page and pipes the client ID, client secret, and refresh token directly to Wrangler Pages secrets. It does not print or write token values to the repository. Set the same three secrets separately for staging and production. Never put credentials in GitHub variables, frontend builds, logs, or committed files.

Required Pages secrets:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REFRESH_TOKEN`

Required Pages variables:

- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`
- `ALLOWED_EMAILS`

The refresh token is shared by all allowlisted users and can access app-created files in the account's Drive. Protect the Cloudflare Access policy and Pages secrets accordingly.

## Staging checklist

1. Verify Access blocks an unlisted email and the Functions API returns 401 without a valid Access JWT.
2. Verify same-origin writes without the CSRF cookie/header pair fail, and valid app writes succeed.
3. Open an app-created Drive Markdown file, edit and save it, and verify the resulting content and `md5Checksum` in Drive.
4. Edit the file directly in Drive while it is open in the app; confirm the app reports a pre-write conflict. Confirm a concurrent write during upload is detected after the write and the Drive revision history remains available.
5. Verify expired credentials retain the local draft and the user can reconnect through Access.
6. Confirm Chromium File System Access, WebKit file input/download fallback, and draft recovery after reload.
7. Run the complete Chromium and WebKit E2E suite, confirm zero CSP violations, then promote the tested configuration to production.

The shared-Drive OAuth, Access dashboard, DNS, and staging smoke test require account/dashboard credentials and are not performed by a source-only checkout.

## License and attribution

Frontend portions derived from xaceflyer's MD Editor v2.0.0 remain under the original MIT license. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
