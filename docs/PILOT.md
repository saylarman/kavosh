# Release A RC.5 | پایلوت اوبونتو

Ubuntu runtime unverified. Use a dedicated test host and synthetic data until acceptance. No production authorization. No automatic external collection.

اجرای این نسخه روی اوبونتو هنوز تأیید نشده است. برای آزمون از میزبان اختصاصی با اطلاعات آزمایشی استفاده کنید. پیش از نصب، هش را با مقدار دریافتی از کانال مطمئن تطبیق دهید. دستورهای زیر برای هر دو زبان یکسان‌اند.

## Transfer and verify | انتقال و تأیید

In Windows PowerShell, from the package directory, replace the server address. Use a fresh private destination. Check the printed hash against the release report.

```powershell
$server = Read-Host 'user@server'
$file = Get-Item (Read-Host 'Package filename')
Get-FileHash $file.FullName
scp $file.FullName "${server}:pilot.tar.gz"
ssh $server
```

On Ubuntu 24.04 amd64, provision a supported Node 24 with npm in /usr/bin using an approved signed APT repository. The default OS candidate may be too old. Never pipe downloaded scripts into root. The following guard requires a 24.x candidate. Use a clean system with systemd, 2+ CPUs, 4+ GB RAM and 10+ GiB free, preferably 8 GB RAM for Next builds. Allow outbound HTTPS to package mirrors, npm, Prisma and Playwright.

در اوبونتو ۲۴٫۰۴ با معماری amd64 ابتدا مخزن امضاشدهٔ مورد اعتماد برای Node 24 را تنظیم کنید. اگر نسخهٔ پیشنهادی ۲۴ نیست ادامه ندهید. حداقل دو هسته، چهار گیگابایت حافظه و ده گیگابایت فضای آزاد لازم است.

```bash
set -e
umask 077
read -rp 'Trusted SHA256: ' sha
[[ $sha =~ ^[0-9a-f]{64}$ ]] || exit 1
echo "$sha  pilot.tar.gz" | sha256sum -c -
mkdir pilot-rc5
tar --no-same-owner -xzf pilot.tar.gz -C pilot-rc5
cd pilot-rc5
cat RELEASE-MANIFEST.json
sudo apt-get update
apt-cache policy nodejs
apt-cache policy nodejs | grep -Eq 'Candidate: (.*:)?24\.' || exit 1
sudo apt-get install nodejs iproute2
bash scripts/ubuntu/install.sh check
sudo bash scripts/ubuntu/install.sh fresh
```

Type INSTALL only after reviewing the operation. Fresh mode installs local PostgreSQL 16 and Redis with dedicated random credentials, Nginx and build dependencies. Enter administrator email and a unique long password twice when prompted. Keep the SSH session open. A failed installation leaves state for inspection. Do not delete the database or repeat fresh mode. For an interrupted administrator prompt after migrations, use sudo kavoshctl admin, then sudo systemctl daemon-reload and sudo systemctl enable --now nginx kavosh-api kavosh-web kavosh-worker.

با تأیید INSTALL نصب سرویس‌ها و ایجاد پایگاه داده انجام می‌شود. ایمیل مدیر و رمز قوی را در ترمینال وارد کنید. اگر نصب نیمه‌کاره ماند، پایگاه داده را پاک نکنید. برای تکرار مرحلهٔ ساخت مدیر روی پایگاه خالی از دستور بالا استفاده کنید.

### Existing services | سرویس‌های موجود

Instead of fresh, provision an empty database named kavosh owned by a restricted login with schema creation permission (PostgreSQL 16–18, matching pg_dump), and a dedicated empty Redis 7 with password, noeviction, persistence and BullMQ permissions. Supply only DATABASE_URL and REDIS_URL as two unquoted KEY=value lines with URL-encoded credentials. Remote connections require trusted TLS with sslmode=verify-full and rediss respectively. This authorizes migrations and queue use. Do not reuse a shared database.

به‌جای fresh برای سرویس‌های آماده، دو نشانی را در فایل خصوصی زیر قرار دهید. پایگاه داده و صف باید اختصاصی و خالی باشند. رمزها را در خط فرمان ننویسید.

```bash
sudo install -m 600 /dev/null /root/kavosh-rc5.connections.new
sudoedit /root/kavosh-rc5.connections.new
sudo bash scripts/ubuntu/install.sh existing /root/kavosh-rc5.connections.new
```

## Access | ورود

From a second Windows terminal, keep the tunnel open and visit http://localhost:8080 in Edge. Only SSH needs inbound access. Leave 3000, 3001, 5432, 6379 and 8080 private. No firewall changes. For approved domain access adapt scripts/linux/nginx.conf.example with a valid certificate and matching HTTPS PUBLIC_ORIGIN, test nginx -t, reload and restart the app. Retain the local listener for diagnostics.

در پنجرهٔ دیگری از ویندوز تونل را باز نگه دارید و با همان نشانی localhost وارد شوید. پورت‌های داخلی را عمومی نکنید. پس از ورود، سازمان، کاربر، تیم، موضوع و قاعده بسازید و دسترسی‌ها را بررسی کنید. فعال‌سازی پایش هر منبع نیاز به مجوز جداگانه دارد.

```powershell
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 $server
```

## Acceptance and recovery | پذیرش و بازیابی

```bash
sudo kavoshctl version
sudo kavoshctl start
sudo kavoshctl status
sudo kavoshctl health
sudo kavoshctl diagnostics
sudo kavoshctl logs
sudo kavoshctl restart
sudo kavoshctl health
sudo kavoshctl backup
```

Check login and organization, team, topic and rule persistence across restart. Use only separately authorized accounts to configure connections, register and activate a source, run collection and confirm Job Center completion, protected evidence, matching, analysis, review, report and notification. Revoke source and connection independently and recheck evidence. Record actual results. Diagnostics prints error counts only. Keep logs private. Optional provider settings belong in the protected /opt/kavosh/.env or existing connection UI. Edit as kavosh, verify mode 600, restart. Keep encrypted off-host copies of configuration, backup directory and sibling metadata. Test isolated restore and follow [upgrade and recovery](UPGRADE.md) before upgrading.

گزارش diagnostics فقط شمار خطاها را نشان می‌دهد. لاگ خام، کلیدها و نسخهٔ پشتیبان را ارسال نکنید. پس از شروع مجدد، ماندگاری داده، تکمیل کار صف و لغو مستقل مجوز منبع و اتصال را بررسی کنید. تنظیمات را جداگانه رمزگذاری و نگهداری کنید. پیش از ارتقا [راهنمای بازیابی](UPGRADE.md) را اجرا کنید. در صورت شکست مهاجرت، سرویس‌ها را متوقف نگه دارید و روی میزبان مجزا بازیابی کنید.
