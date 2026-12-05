# Visual Studio Code থেকে Cloudflare Deploy

এই guide অনুযায়ী আপনার Windows PC-তে Visual Studio Code, Git ও Node.js ব্যবহার করে TeleCloud Cloudflare-এ deploy করা যাবে।

## Login server error fix — সহজ এক-command deployment

আগে থেকে repository থাকলে VS Code-এ সেই `telecloud-drive` folderটি খুলে PowerShell terminal-এ চালান:

```powershell
git pull
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

Scriptটি নিজে থেকেই dependencies install, production build, lint, D1 schema verification, শুধু missing Telegram column যোগ করা, Cloudflare deploy এবং production health check করবে। `migration-v2.sql` আলাদা করে চালাতে হবে না। Database script **বারবার চালানো নিরাপদ**—existing table/column মুছে ফেলে না এবং duplicate migration এড়ায়।

প্রথমবার Cloudflare authentication না থাকলে আগে:

```powershell
npx.cmd wrangler login
```

Deployment শেষে health check-এ এই তিনটি মান থাকা দরকার:

```json
{"ok":true,"service":"telecloud","database":"ready"}
```

`database:"setup_required"` বা `database:"unavailable"` দেখালে login চেষ্টা বন্ধ রেখে terminal-এর D1/Wrangler errorটি সমাধান করুন। Password, token বা Telegram session পাঠাবেন না।

## ১. প্রয়োজনীয় software

নিচেরগুলো ইনস্টল করুন:

1. **Visual Studio Code**
2. **Git for Windows**
3. **Node.js 24 LTS**
4. Visual Studio Code-এর built-in terminal ব্যবহার করবেন

Node.js install হলে নিচের command দুইটি চালিয়ে version যাচাই করুন:

```powershell
node --version
npm --version
```

ভালো হলে Node version `v24.x` হবে।

## ২. Source নামান

Visual Studio Code খুলে terminal চালু করুন (`Ctrl + ``)। তারপর:

```powershell
git clone https://github.com/Sobuj7171/telecloud-drive.git
cd telecloud-drive
```

## ৩. Dependencies install

```powershell
npm install --ignore-scripts
```

## ৪. Local build যাচাই

```powershell
npm run build
npm run lint
```

Build সফল হলে `dist` folder তৈরি হবে।

## ৫. Cloudflare login

```powershell
npx wrangler login
```

Browser খুলে Cloudflare account approve করুন। যদি আগের authentication ভুলে থাকে:

```powershell
npx wrangler logout
npx wrangler login
```

## ৬. D1 database তৈরি

```powershell
npx wrangler d1 create telecloud_db
```

Command শেষে database ID দেখাবে। উদাহরণ:

```text
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

Visual Studio Code-এ `wrangler.toml` খুলে নিচের placeholder-এর জায়গায় ID বসান:

```toml
database_id = "আপনার-database-id"
```

## ৭. Production origin সেট করুন

Worker deploy করার পর যে URL পাবেন, তা আগে থেকে জানা না থাকলে placeholder রাখুন। Deploy-এর পর পরিবর্তন করতে হবে।

`wrangler.toml`-এর `APP_ORIGINS`-এ deployed URL যুক্ত করুন। কোনো trailing slash দেবেন না:

```toml
APP_ORIGINS = "https://YOUR-WORKER.workers.dev,capacitor://localhost"
```

## ৮. Remote database schema চালান

```powershell
npx wrangler d1 execute telecloud_db --remote --file=./schema.sql
```

## ৯. Admin secrets সেট করুন

প্রথমে User ID দিন:

```powershell
npx wrangler secret put ADMIN_LOGIN_ID
```

তারপর Admin password দিন:

```powershell
npx wrangler secret put ADMIN_PASSWORD
```

Password কমপক্ষে ১২ অক্ষরের শক্তিশালী এবং random রাখুন। এই password chat, screenshot বা GitHub-এ দেবেন না। Existing configured admin-এর password secret-এর সঙ্গে না মিললে বা stored hash/salt ক্ষতিগ্রস্ত হলে, বর্তমান সঠিক `ADMIN_PASSWORD` দিয়ে login করলে Worker সেটি repair করবে এবং পুরোনো admin sessions বাতিল করবে। এই recovery শুধু মিলে যাওয়া active `ADMIN_LOGIN_ID`-এর জন্য; customer বা অন্য admin account বদলায় না।

## ১০. Deploy

```powershell
npm run deploy
```

Deploy শেষ হলে command output-এ Worker URL দেখাবে। ব্রাউজারে খুলে নিচের URL test করুন:

```text
https://YOUR-WORKER.workers.dev/api/health
```

সফল হলে response হবে:

```json
{"ok":true,"service":"telecloud","database":"ready"}
```

## ১১. Production origin আপডেট

প্রথম deploy-এর পর পাওয়া Worker URL `wrangler.toml`-এর `APP_ORIGINS`-এ বসিয়ে আবার deploy করুন:

```powershell
npm run deploy
```

## ১২. App test

1. Worker URL খুলুন
2. `ADMIN_LOGIN_ID` ও `ADMIN_PASSWORD` দিয়ে login করুন
3. Settings → Admin থেকে customer User ID ও temporary password তৈরি করুন
4. Logout করে নতুন customer login test করুন
5. Settings থেকে নিজের Telegram API ID, API Hash, phone, OTP ও 2FA test করুন
6. একটি ছোট file upload করে Saved Messages-এ যায় কি না দেখুন

## ভবিষ্যৎ update deploy

প্রতিবার কোড বদলানোর পর:

```powershell
git pull
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

এতে প্রতিবার database verification এবং deploy-এর পর live health check হবে।

## সমস্যা হলে

- `Invalid API Token` হলে `npx wrangler logout` করে আবার login করুন।
- D1 error হলে database ID আবার মিলিয়ে দেখুন।
- Telegram upload fail হলে আগে Settings-এ Saved Messages সংযোগ active আছে কি না যাচাই করুন।
- API credentials, password, OTP বা token কারো সাথে share করবেন না।

## v2.3 আপডেট — Account key sync + Trash/Favorites/Stats

এই আপডেটে database-এ নতুন column লাগবে (`users.e2ee_*`, `files.is_favorite`, `files.deleted_at`)। ভয়ের কিছু নেই—নিচের দুই command-ই যথেষ্ট; `setup-database.ps1` নিজে থেকে **শুধু missing columns** যোগ করবে (বারবার চালানো নিরাপদ, পুরনো ডেটা অক্ষত):

```powershell
git pull
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

`migration-v3.sql` আলাদা করে চালানোর দরকার নেই; manual migration পছন্দ হলে পুরনো DB-তে **শুধু একবার** চালাবেন।

## v2.2 আপডেট — নতুন ব্র্যান্ডিং + End-to-end এনক্রিপশন

এই ভার্সনে অ্যাপের নতুন TeleCloud লোগো, নীল/কমলা light-theme ব্র্যান্ডিং এবং **সব আপলোডের জন্য end-to-end এনক্রিপশন** যুক্ত হয়েছে। প্রতিটি ফাইল আপলোডের আগে ডিভাইসে AES-256-GCM দিয়ে encrypt হয়; Telegram-এ শুধু ciphertext যায়, ফাইলের নামও নয়। Decrypt শুধু অ্যাপের ভেতরে।

**এই আপডেটের জন্য শুধু `git pull` + deploy-ই যথেষ্ট — কোনো database migration বা Worker পরিবর্তন লাগে না।**

**লোগো ও আইকন (গুরুত্বপূর্ণ):** নতুন ব্র্যান্ড PNG গুলো (`public/telecloud-logo.png` এবং `public/icons/`-এর icon-192, icon-512, apple-touch-icon, favicon-64) GitHub-এ binary আকারে নেই; এগুলো `telecloud-drive-source.zip`-এ দেওয়া আছে। ZIP থেকে `public` folder-টি copy করে নিজের project-এ বসিয়ে নিন। ফাইলগুলো না থাকলে `deploy-cloudflare.ps1` স্পষ্ট error দেখিয়ে থামবে। একবার বসালে পরের সব আপডেটে আর এই ঝামেলা নেই। প্রথম আপলোডের সময় app একটি Encryption Key তৈরি করতে বলবে (কমপক্ষে ৮ অক্ষর)। **v2.3 থেকে key User ID-এর সঙ্গে account-এ sync হয়**, তাই নতুন ডিভাইসে login করলে auto-unlock হয়। Key change/reset পুরনো ফাইল re-encrypt করে না—পুরনো key-র ফাইল খুলতে পুরনো key লাগবে। আপডেটের আগের plaintext ফাইলগুলো আগের মতোই খোলা যাবে; নতুন আপলোড সব encrypt হবে।

## v2.1 আপডেট — নতুন ফিচার (Login/Register/Forgot + Telegram session sync)

এই ভার্সনে Login পেজে **User Create** ও **Forgot Password** যুক্ত হয়েছে এবং Telegram তথ্য একবার দিলেই সব ডিভাইসে থাকে। পুরনো database-এ নতুন column লাগবে। সহজ ও নিরাপদ উপায়:

```powershell
git pull
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

`setup-database.ps1` প্রথমে `schema.sql`-এর সব `IF NOT EXISTS` table/index নিশ্চিত করে, তারপর `PRAGMA table_info(users)` দেখে শুধু missing Telegram column যোগ করে। তাই `migration-v2.sql` আলাদা করে চালানোর দরকার নেই। Manual migration ব্যবহার করলে সেটি পুরনো database-এ **শুধু একবার** চালাবেন; নতুন database হলে `schema.sql`-ই যথেষ্ট।

### ঐচ্ছিক কিন্তু সুপারিশকৃত: Telegram session encryption

Telegram session সার্ভারে থাকায় সেটি AES-256-GCM দিয়ে এনক্রিপ্ট করে রাখতে একটি secret key সেট করুন:

```powershell
npx wrangler secret put TG_SESSION_KEY
```

Key হিসেবে **৩২ বাইটের random base64** দিন। PowerShell-এ এভাবে বানাতে পারেন:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes)
```

আউটপুটটা কপি করে secret-এ বসান। Key না দিলেও সব চলবে (session plaintext-এ থাকবে); key পরে দিলে আগের session-ও কাজ করবে। Key হারালে সংরক্ষিত session আর খোলা যাবে না — তখন Settings থেকে Telegram আবার connect করতে হবে।

### Forgot Password কীভাবে কাজ করে

User Forgot Password চাপলে অনুরোধ Admin panel-এ যায়। Admin → Password reset requests থেকে নতুন temporary পাসওয়ার্ড সেট করে user-কে দেবেন।
