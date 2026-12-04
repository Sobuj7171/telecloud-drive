# Visual Studio Code থেকে Cloudflare Deploy

এই guide অনুযায়ী আপনার Windows PC-তে Visual Studio Code, Git ও Node.js ব্যবহার করে TeleCloud Cloudflare-এ deploy করা যাবে।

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

Password কমপক্ষে ১২ অক্ষরের শক্তিশালী এবং random রাখুন। এই password chat, screenshot বা GitHub-এ দেবেন না। Bootstrap admin একবার তৈরি হলে later secret change সেই admin password বদলায় না।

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
{"ok":true,"service":"telecloud"}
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
npm run build
npm run lint
npm run deploy
```

## সমস্যা হলে

- `Invalid API Token` হলে `npx wrangler logout` করে আবার login করুন।
- D1 error হলে database ID আবার মিলিয়ে দেখুন।
- Telegram upload fail হলে আগে Settings-এ Saved Messages সংযোগ active আছে কি না যাচাই করুন।
- API credentials, password, OTP বা token কারো সাথে share করবেন না।

## v2.1 আপডেট — নতুন ফিচার (Login/Register/Forgot + Telegram session sync)

এই ভার্সনে Login পেজে **User Create** ও **Forgot Password** যুক্ত হয়েছে এবং Telegram তথ্য একবার দিলেই সব ডিভাইসে থাকে। পুরনো database-এ নতুন column লাগবে, তাই update-এর সময় **migration চালানো বাধ্যতামূলক**:

```powershell
git pull
npm install --ignore-scripts
npx wrangler d1 execute telecloud_db --remote --file=./migration-v2.sql
npm run deploy
```

⛔ `migration-v2.sql` শুধু **একবার** চালাবেন (পুরনো database-এ)। নতুন database হলে `schema.sql`-ই যথেষ্ট। Migration না চালিয়ে deploy করলে register/Telegram সংযোগে error আসবে।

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
