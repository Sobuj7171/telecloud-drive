# TeleCloud Drive

TeleCloud হলো Bengali-first, responsive cloud-drive অ্যাপ। ফাইল ব্যবহারকারীর নিজের **Telegram Saved Messages**-এ যায়; Cloudflare D1-তে শুধু অ্যাকাউন্ট, সেশন, ফোল্ডার/অ্যালবাম ও ফাইলের metadata থাকে—মূল ফাইল থাকে না।

## End-to-end এনক্রিপশন

- **প্রতিটি আপলোড (ড্রাইভ, গ্যালারি, auto-backup) ব্যবহারকারীর ডিভাইসে AES-256-GCM (২৫৬-bit) দিয়ে encrypt হয়ে তারপর Telegram-এ যায়।** Telegram বা Saved Messages-এ ফাইলের আসল content-এর বদলে শুধু ciphertext থাকে; ফাইলের নামও যায় না (Telegram-এ নাম থাকে `telecloud.enc`, caption: "TeleCloud • encrypted backup")।
- Decrypt হয় শুধু অ্যাপের ভেতরে—preview, download ও gallery thumbnail সব key দিয়ে decrypt করে।
- Key মডেল: প্রথম আপলোডের আগে একটি **Encryption Key** (কমপক্ষে ৮ অক্ষর) তৈরি হয়। v2.3 থেকে key User ID-এর সঙ্গে account-এ sync ও D1-তে সংরক্ষিত হয়; নতুন ডিভাইসে login করলে auto-unlock হয় এবং key না বদলালে একই key চলতে থাকে।
- Key ভুলে গেলে account password দিয়ে reset করে নতুন key তৈরি করা যায়। **তবে পুরনো key-র encrypted ফাইল পুরনো key ছাড়া খোলা যাবে না**—key change/reset পুরনো ফাইল re-encrypt করে না।
- প্রাইভেট ভল্ট আগের মতোই আছে: vault-এর ফাইল Vault PIN-এর সঙ্গে অতিরিক্ত লক হয় (সব ফাইলের মতোই ciphertext হিসেবে Telegram-এ যায়)।
- এই আপডেটের **আগে** আপলোকৃত ফাইল (is_encrypted=0, কোনো enc_iv নেই) plaintext হিসেবে আছে—সেগুলো আগের মতোই খোলা/ডাউনলোড যায়; নতুন আপলোড সব encrypt হবে।
- v2.3-এর account key sync ব্যবহার করতে updated Worker deploy ও missing D1 columns যোগ করা জরুরি; স্বাভাবিক deploy script দুটোই করে।
## ব্র্যান্ড অ্যাসেট (লোগো ও আইকন)

নতুন TeleCloud লোগো এবং PWA আইকনগুলো (`public/telecloud-logo.png`, `public/icons/*`) binary ফাইল—এগুলো `telecloud-drive-source.zip`-এ দেওয়া আছে। ZIP থেকে `public` folder copy করে project-এ বসান; `deploy-cloudflare.ps1` ফাইলগুলো না পেলে স্পষ্ট নির্দেশনা দেখাবে।


## v2.3 — Account-synced E2E key, Trash, Favorites ও আরও

- **Encryption Key এখন account-এ (User ID-এর সাথে) D1-তে সংরক্ষিত:** নতুন ডিভাইসে login করলেই auto-unlock; key পরিবর্তন না করা পর্যন্ত একই key চলে। Settings থেকে **Key পরিবর্তন** ও **Key ভুলে গেছি** (account পাসওয়ার্ড দিয়ে reset) আছে। সতর্কতা: key বদলালে/reset করলে পুরনো key-র encrypted ফাইল পুরনো key ছাড়া খোলে না। `TG_SESSION_KEY` secret সেট থাকলে stored key AES-256-GCM encrypted থাকে; না থাকলে base64-obfuscated—তাই secret সেট করা জরুরি। Server-side key sync মানে Worker technically key পড়তে পারে (আগের strict device-only E2E থেকে এক ধাপ tradeoff)।
- **Trash / Recycle Bin:** Delete চাপলে ফাইল সরাসরি মুছে না গিয়ে Trash-এ যায়; সেখান থেকে **Restore** বা **Permanently Delete** (Telegram message-ও মুছে যায়)।
- **Rename, Move, Favorite:** ফাইলের নাম বদলানো, ফোল্ডারে move করা এবং স্টার মার্ক (`PATCH /api/files`)। Sidebar-এ **ফেভারিট** view (`GET /api/drive?favorites=1`)।
- **Password Change:** Settings থেকে নিজের পাসওয়ার্ড বদলানো (`POST /api/auth/change-password`); admin-এর আগের reset-ও আছে।
- **Storage Analytics:** `GET /api/stats`—মোট ফাইল/সাইজ, ফেভারিট ও Trash-এর হিসাব; ড্রাইভের stats strip-এ দেখা যায়।
- **Database:** `schema.sql`-এ নতুন columns (`users.e2ee_*`, `files.is_favorite`, `files.deleted_at`)। পুরনো DB-তে `deploy-cloudflare.ps1` চালালেই `setup-database.ps1` নিজে থেকে missing columns যোগ করবে; `migration-v3.sql` manual একবারের বিকল্প।

## যা আছে

- User ID + password দিয়ে customer login
- Login পেজে নিজে account তৈরি (User Create) — Telegram API ID/Hash, phone ও OTP/2FA দিয়ে ভেরিফাই করে
- Forgot Password — অনুরোধ Admin panel-এ যায়, Admin নতুন পাসওয়ার্ড সেট করে দেন
- Telegram তথ্য ও session সার্ভারে সংরক্ষিত: নতুন ফোন/ডিভাইসে login করলেও আবার দিতে হয় না
- Admin panel থেকে customer তৈরি, suspend, reactivate ও password reset
- অ্যাপের ভেতরেই Telegram API credentials, phone, OTP ও optional 2FA login
- Saved Messages-এ upload, download ও delete
- Folder, gallery, album, search, grid/list view ও activity history
- End-to-end এনক্রিপশন: সব আপলোড AES-256-GCM ciphertext হিসেবে Telegram-এ যায়; decrypt শুধু অ্যাপে
- PIN-সুরক্ষিত Private Vault; vault ফাইল Vault PIN-এর অতিরিক্ত লকে encrypt হয়
- অ্যাপ খোলা থাকলে নির্বাচিত folder ৩০ সেকেন্ড অন্তর auto-backup scan
- Cloudflare Worker + D1 backend এবং PWA
- Capacitor Android ও Electron Windows packaging
- GitHub Actions-এ Cloudflare deployment, APK এবং Windows build workflow

## গুরুত্বপূর্ণ সীমাবদ্ধতা

- Browser বা অ্যাপ বন্ধ থাকলে continuous background folder backup হয় না। Android/iOS-এর native background-service এই সংস্করণে নেই।
- Telegram-এর file size/rate limits প্রযোজ্য।
- Telegram session সার্ভারে (D1) সংরক্ষিত থাকে যাতে সব ডিভাইসে কাজ করে। `TG_SESSION_KEY` secret (৩২ বাইটের base64) সেট করলে session AES-256-GCM দিয়ে এনক্রিপ্ট হয়ে থাকে; key না থাকলে plaintext থাকে। Key হারালে সংরক্ষিত session পুনরুদ্ধার যাবে না।
- APK workflow একটি **debug APK** তৈরি করে। Play Store-এর জন্য release signing আলাদাভাবে যুক্ত করতে হবে।
- Windows artifacts unsigned; প্রথম চালানোর সময় SmartScreen সতর্কতা দেখাতে পারে।

## Local development

প্রয়োজন: Node.js 24+, npm এবং Cloudflare Wrangler।

```bash
npm install --ignore-scripts
cp .dev.vars.example .dev.vars
# .dev.vars-এ একটি লম্বা random ADMIN_PASSWORD দিন
npm run db:local
npm run dev
```

Wrangler সাধারণত `http://localhost:3000`-এ অ্যাপ চালায়। প্রথম admin login-এর সময় `.dev.vars`-এর credentials দিয়ে bootstrap admin তৈরি হয়। Admin user ID কমপক্ষে ৩ অক্ষর এবং password কমপক্ষে ১২ অক্ষর হতে হবে।

Frontend-only UI কাজের জন্য `npm run dev:ui`; তবে login/API ব্যবহার করতে Worker চালু থাকতে হবে।

```bash
npm run build
npm run lint
```

## Cloudflare production setup

### 1. D1 database

Cloudflare account-এ login করে:

```bash
npx wrangler login
npx wrangler d1 create telecloud_db
```

Command-এর output থেকে `database_id` কপি করে `wrangler.toml`-এর `REPLACE_WITH_YOUR_D1_DATABASE_ID` বদলান।

### 2. Bootstrap admin secrets

```bash
npx wrangler secret put ADMIN_LOGIN_ID
npx wrangler secret put ADMIN_PASSWORD
```

`ADMIN_PASSWORD` কমপক্ষে ১২ অক্ষরের unique, random password ব্যবহার করুন। Secret বা password chat, source code, screenshot বা public issue-এ দেবেন না। Existing configured admin-এর password secret-এর সঙ্গে না মিললে বা stored hash/salt ক্ষতিগ্রস্ত হলে, বর্তমান সঠিক `ADMIN_PASSWORD` দিয়ে login করলে Worker সেটি নিরাপদে পুনরায় hash করে repair করবে এবং পুরোনো admin sessions বাতিল করবে। এই recovery শুধু `ADMIN_LOGIN_ID`-এর সঙ্গে মেলে এমন active admin-এর জন্য; customer বা অন্য admin account বদলায় না।

### 3. Allowed origins ও deploy

`wrangler.toml`-এর `APP_ORIGINS` production origin যুক্ত করে আপডেট করুন। Comma-separated list-এ trailing slash দেবেন না। Android WebView-এর `capacitor://localhost` ইতিমধ্যে আছে।

```bash
npm run db:init
npm run deploy
```

Deploy-এর পর Worker URL খুলে `/api/health` পরীক্ষা করুন। সঠিক অবস্থায় response-এ `ok:true`, `service:"telecloud"` এবং `database:"ready"` থাকবে। Database setup অসম্পূর্ণ হলে endpoint `503` এবং missing table/column দেখাবে। তারপর admin login করে Settings → Admin থেকে customer account তৈরি করুন।

Windows VS Code-এ পুরো process এক command-এ চালাতে পারেন:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

এটি build, lint, idempotent D1 setup, deploy ও health check করে। Login request-এর আগেও Worker database readiness যাচাই করে; activity-history লিখতে ব্যর্থ হলে সফল login আর 500 হয়ে যায় না।

## Telegram connection

প্রতিটি ব্যবহারকারী Settings থেকে:

1. `https://my.telegram.org` → **API development tools** থেকে নিজের API ID ও API Hash নেবেন।
2. TeleCloud-এ API ID, API Hash ও phone number দিয়ে OTP পাঠাবেন।
3. Telegram-এ পাওয়া code এবং 2FA চালু থাকলে password দেবেন।
4. সফল হলে upload সরাসরি Saved Messages (`me`)-এ হবে।

এই সংযোগ Telegram bot token ব্যবহার করে না। API credentials ও OTP কাউকে পাঠাবেন না। Live OTP/file transfer release করার আগে নিজের Telegram account দিয়ে পরীক্ষা করুন।

## Android APK

Production Worker URL জানা থাকলে:

```bash
VITE_API_BASE_URL="https://YOUR-WORKER.example.workers.dev" npm run cap:add
VITE_API_BASE_URL="https://YOUR-WORKER.example.workers.dev" npm run cap:sync
cd android
./gradlew assembleDebug
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk`

Windows/macOS-এ প্রথম command-এর environment syntax আলাদা হতে পারে। Android Studio খুলে `npx cap open android`ও ব্যবহার করা যায়। Release APK/AAB তৈরির আগে signing config ও secure key storage যোগ করুন।

## Windows

`desktop/app-config.json`-এ deployed web app URL দিন:

```json
{"url":"https://YOUR-WORKER.example.workers.dev"}
```

তারপর Windows machine-এ:

```bash
npm install --ignore-scripts
npm run build:desktop
```

`release/` folder-এ NSIS installer ও portable EXE তৈরি হবে। Remote URL থাকলে Windows app deployed UI ব্যবহার করে; না থাকলে bundled `dist` খোলে, যা cross-origin API-এর জন্য আলাদা CORS configuration চাইতে পারে।

## Visual Studio Code deployment

Windows PC-তে Visual Studio Code, Git ও Node.js দিয়ে step-by-step Cloudflare deploy করতে [DEPLOY.md](DEPLOY.md) দেখুন।

## GitHub Actions

তিনটি workflow **Actions** tab থেকে manually চালানো যায়:

| Workflow | প্রয়োজনীয় repository configuration | Output |
|---|---|---|
| Deploy to Cloudflare | Secret: `CLOUDFLARE_API_TOKEN`; Variables: `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID` | Worker + assets deployment |
| Build Android APK | Variable: `TELECLOUD_API_URL` | Debug APK artifact |
| Build Windows app | Variable: `TELECLOUD_APP_URL` | NSIS + portable EXE artifacts |

Cloudflare token-এ Workers Scripts edit, D1 edit এবং Account Settings read-এর মতো প্রয়োজনীয় সীমিত permission দিন। Token repository secret-এ রাখুন, chat-এ নয়।

Deploy-এর আগে Wrangler secrets সেট করুন। Actions deploy workflow schema চালায় ও site deploy করে; এটি admin password সেট করে না। APK/Windows build-এর আগে Cloudflare deploy সম্পন্ন করে URL variables পূরণ করুন। Build শেষে **Actions → workflow run → Artifacts** থেকে ফাইল ডাউনলোড করুন।

## API ও security model

- Password: random salt সহ PBKDF2-SHA-256।
- App bearer token: cryptographically random; D1-তে SHA-256 hash মাত্র।
- প্রতিটি protected route token থেকে user নির্ধারণ করে; client-supplied user ID বিশ্বাস করে না।
- Customer suspension-এর পর existing session-ও 401 পায়।
- প্রতিটি file/folder/album operation ownership check করে।
- Vault key device-এ PIN থেকে derive হয়; PIN বা plaintext key Cloudflare-এ যায় না।
- Account-synced E2E key D1-তে থাকে; `TG_SESSION_KEY` থাকলে AES-256-GCM দিয়ে encrypted at rest। এই cross-device sync-এর tradeoff হলো Worker technically key পড়তে পারে। Password-verified reset পুরনো key মুছে দেয়, কিন্তু পুরনো encrypted ফাইল পুনরুদ্ধার করে না।
- Telegram session, Vault PIN ও E2E key একই device-এর অন্য ব্যবহারকারী বা XSS থেকে সম্পূর্ণ নিরাপদ নয়—device security ও trusted deployment জরুরি।
- Telegram session D1-এ থাকে; `TG_SESSION_KEY` দিলে AES-256-GCM এনক্রিপ্টেড। Worker/D1 access পেলে session পাওয়া যেতে পারে—secret ও token সুরক্ষিত রাখুন।

## Project structure

```text
src/                    React UI, Telegram client, Vault ও API client
worker.js               Cloudflare Worker API + health/security headers
schema.sql              D1 schema
setup-database.ps1      Idempotent remote D1 verification/repair
deploy-cloudflare.ps1   VS Code build, database check, deploy ও health verification
wrangler.toml           Worker/assets/D1 configuration
capacitor.config.json   Android app configuration
desktop/                Electron Windows shell
.github/workflows/      Deployment এবং desktop/mobile builds
```

পুরনো database-এ v2.1-এ আপডেট করতে Windows VS Code-এ `deploy-cloudflare.ps1` চালান। এটি `setup-database.ps1` দিয়ে শুধু missing column যোগ করবে। Manual migration ব্যবহার করলে deploy-এর আগে `migration-v2.sql` একবার চালান; এটি বারবার চালাবেন না।

Production-এ যাওয়ার আগে dependency updates, independent security review, Telegram live test এবং real-device Android/Windows smoke test সম্পন্ন করুন।
