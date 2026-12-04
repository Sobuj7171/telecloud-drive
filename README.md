# TeleCloud Drive

Secure Bengali-first Telegram Saved Messages cloud drive for web, Android, and Windows.

Full setup, deployment, Android, Windows, Telegram, and GitHub Actions instructions are included in this document.

## Features

- User ID + password login and Admin-managed customer access
- In-app Telegram API credentials, OTP, and optional 2FA
- Upload, download, and delete in Telegram Saved Messages
- Folders, gallery, albums, activity, and encrypted Private Vault
- Folder scanning every 30 seconds while the app is open
- Cloudflare Worker + D1, PWA, Capacitor Android, Electron Windows

Cloudflare stores account/session and file metadata only—not original file content.

## Local development

Requires Node.js 24+.

```bash
npm install --ignore-scripts
cp .dev.vars.example .dev.vars
# Set a long random ADMIN_PASSWORD in .dev.vars
npm run db:local
npm run dev
```

The first login bootstraps the admin from `.dev.vars`. Use `npm run build` and `npm run lint` for release checks.

## Cloudflare setup

```bash
npx wrangler login
npx wrangler d1 create telecloud_db
```

Copy the returned database ID into `wrangler.toml`, then configure secrets:

```bash
npx wrangler secret put ADMIN_LOGIN_ID
npx wrangler secret put ADMIN_PASSWORD
npm run db:init
npm run deploy
```

Add the production origin to `APP_ORIGINS` without a trailing slash. Never send passwords or API tokens in chat or commit them to source control. Changing bootstrap secrets does not change an already-created admin password.

## Telegram

Each user opens Settings and enters their own API ID/API Hash from https://my.telegram.org, phone number, OTP, and optional 2FA password. Successful uploads go to Saved Messages (`me`). Credentials and Telegram sessions remain on the device. Test live OTP and file transfer before production release.

## Android APK

```bash
VITE_API_BASE_URL="https://YOUR-WORKER.example.workers.dev" npm run cap:add
VITE_API_BASE_URL="https://YOUR-WORKER.example.workers.dev" npm run cap:sync
cd android
./gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`. Add release signing before Play Store distribution.

## Windows

Set `desktop/app-config.json` to your deployed URL:

```json
{"url":"https://YOUR-WORKER.example.workers.dev"}
```

On Windows, run `npm install --ignore-scripts` then `npm run build:desktop`. NSIS and portable EXE files are written to `release/`. Builds are unsigned and may trigger SmartScreen.

## GitHub Actions

Run workflows manually from the Actions tab after setting:

| Workflow | Repository configuration | Output |
|---|---|---|
| Deploy to Cloudflare | Secret `CLOUDFLARE_API_TOKEN`; variables `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID` | Worker and assets |
| Build Android APK | Variable `TELECLOUD_API_URL` | Debug APK artifact |
| Build Windows app | Variable `TELECLOUD_APP_URL` | NSIS and portable EXE artifacts |

Set Wrangler admin secrets before deployment. Download builds from the workflow run's Artifacts section.

## Security and limitations

- Salted PBKDF2-SHA-256 password hashes; only SHA-256 hashes of random bearer tokens are stored.
- Every protected API derives identity from the token and checks resource ownership.
- Suspended users' existing sessions are rejected.
- Vault files are encrypted with AES-256-GCM before upload; the PIN is not sent to Cloudflare.
- Browser/app-closed background backup is not supported.
- Telegram size/rate limits apply. This is not a Telegram bot integration.
- Perform dependency review, independent security testing, Telegram live tests, and real-device tests before production.
