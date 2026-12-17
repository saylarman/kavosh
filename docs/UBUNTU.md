# RC.4 candidate • Native Ubuntu and hybrid setup | راه‌اندازی اوبونتو و ترکیبی

Runtime unverified. Target Ubuntu Server 24.04 LTS with systemd, Node 24 at /usr/bin/node, npm, curl, OpenSSL, PostgreSQL 16–18 with matching client tools and Redis 7 with persistence and no eviction. Prisma 7 and BullMQ 5 are lockfile dependencies. Use a dedicated test Redis and separate restricted kavosh, kavosh_test and empty kavosh_restore databases. Do not expose their ports. See [configuration](OPERATIONAL-SETUP-CHECKLIST.md).

اجرای واقعی اوبونتو تأیید نشده است. مدیر مجاز باید حساب غیرریشهٔ kavosh، وابستگی‌های بالا و پایگاه‌های مستقل را فراهم کند. بسته را در مسیر زیر قرار دهید. مالک پوشهٔ برنامه و فضای خصوصی باید همین حساب باشد. فایل موجود را جایگزین نکنید.

As the kavosh account in a fresh /opt/kavosh checkout, with private /var/lib/kavosh provisioned by the administrator, run only the first command before editing .env. Keep its mode 600. Configure production mode, loopback ports 3000/3001, KAVOSH_STORAGE_ROOT=/var/lib/kavosh/storage and database and Redis URLs including KAVOSH_TEST_REDIS_URL. Set PUBLIC_ORIGIN to http://localhost:3000 for local testing or the approved HTTPS origin. Keep KAVOSH_API_ORIGIN=http://127.0.0.1:3001. Save the encryption key separately for recovery. The session secret field is reserved.

فقط در نصب تازه دستور اول را اجرا کنید. پیش از ادامه، متغیرهای بالا و دسترسی فایل را تنظیم کنید. آزمون صف باید روی ردیس آزمایشی مستقل اجرا شود. پس از ساخت، مدیر نخست را تعاملی ایجاد کنید.

~~~bash
node scripts/initialize-environment.mjs
bash scripts/linux/setup-dependencies.sh
bash scripts/linux/check-environment.sh
bash scripts/linux/setup-database.sh
bash scripts/linux/build.sh
mkdir -p apps/web/.next/cache
bash scripts/linux/initialize-admin.sh
~~~

After separate authorization an administrator can review and install the templates. Do not run the application as root. The optional nginx.conf.example binds only to loopback. Replace the example hostname and certificate paths, verify TLS and obtain approval before network exposure. Service state alone does not verify Worker execution. Check journalctl and execute a controlled job across restart.

مدیر مجاز پس از بازبینی فایل‌های سرویس می‌تواند این دستورات را اجرا کند. وضعیت فعال سرویس برای پذیرش صف کافی نیست. یک کار مجاز را اجرا و ماندگاری آن را بعد از راه‌اندازی مجدد بررسی کنید.

~~~bash
sudo install -m 0644 scripts/linux/kavosh-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start kavosh-api kavosh-worker kavosh-web
bash scripts/linux/status.sh
journalctl -u kavosh-worker.service -n 50
sudo systemctl stop kavosh-web kavosh-worker kavosh-api
~~~

Stop every writer first. As kavosh, use fresh paths under a private existing directory. Restore only trusted backups to isolated empty targets. Verify checksums and data before any upgrade. Stage reviewed new source without overwriting .env, run the upgrade offline, then start and check health. On failure keep writes stopped and validate the previous version against an isolated restore before cutover.

ابتدا همهٔ نویسنده‌ها را متوقف کنید. با حساب کاوش در مسیر خصوصی تازه نسخهٔ پشتیبان بسازید و بازیابی را جداگانه بررسی کنید. ارتقا فقط پس از تأیید پشتیبان و جایگزینی کد بدون تغییر تنظیمات انجام شود. در صورت شکست، سرویس را تا بررسی بازیابی متوقف نگه دارید.

~~~bash
bash scripts/linux/backup.sh --quiesced /private/rc4-backup
bash scripts/linux/restore.sh --confirmed /private/rc4-backup /private/rc4-restore
bash scripts/linux/upgrade.sh --offline-backup-verified
~~~

Hybrid • ترکیبی

Follow QUICKSTART-EN.md or QUICKSTART-FA.md on Windows with private authorized remote URLs. Use PostgreSQL sslmode=verify-full, authenticated rediss:// and trusted CA certificates. Retain the local isolated restore target. Check database permissions and run npm.cmd run test:redis against a dedicated test service. Never disable certificate checks.

در ویندوز راهنمای فارسی را با آدرس‌های خصوصی مجاز اجرا کنید. اعتبار گواهی و نام میزبان را بررسی کنید. برای بازیابی از مقصد محلی مجزا استفاده کنید و پورت‌ها را عمومی نکنید.
