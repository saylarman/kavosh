# راه‌اندازی عملیاتی کاوش

به PowerShell 7،‏ Node.js 24 LTS،‏ PostgreSQL نسخهٔ ۱۶ تا ۱۸ و سرور مجاز سازگار با Redis نیاز دارید. پایگاه داده و نقش محدود برنامه و آزمون را جداگانه بسازید. [راهنمای ویندوز](NATIVE-WINDOWS-SETUP.md) و [چک‌لیست پیکربندی](OPERATIONAL-SETUP-CHECKLIST.md) را ببینید.

در پوشهٔ مخزن یا بستهٔ استخراج‌شده، پیش‌نیازها را بررسی کنید و فایل پیکربندی محلی بسازید.

```powershell
pwsh -NoProfile -File scripts/windows/check-environment.ps1
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

نشانی پایگاه داده، نشانی Redis، مبدأ عمومی و API، کلید رمزنگاری و مسیر فضای ذخیره‌سازی محافظت‌شده را در .env تنظیم کنید. پس از پیکربندی، وابستگی‌ها و مهاجرت را اجرا کنید. مدیر اولیه را با ورود تعاملی گذرواژه بسازید.

```powershell
npm.cmd ci
pwsh -NoProfile -File scripts/windows/setup-database.ps1
pwsh -NoProfile -File scripts/windows/initialize-admin.ps1
pwsh -NoProfile -File scripts/windows/start-dev.ps1 -Operational
```

نشانی اعلام‌شده در ترمینال را باز کنید. نشانی نمونه http://localhost:3000 است. بررسی وضعیت و خاموش‌کردن برنامه را از ترمینال دوم اجرا کنید.

```powershell
pwsh -NoProfile -File scripts/windows/status.ps1
pwsh -NoProfile -File scripts/windows/stop-dev.ps1
```

با حساب مدیر وارد شوید و سازمان و تیم را در مدیریت بسازید. برای دعوت بازبین، ابتدا SMTP مجاز را تنظیم کنید. اتصال و منبع را ثبت و دسترسی را بررسی کنید. موضوع، قاعده و زمان‌بندی را بسازید. در صورت پشتیبانی ارائه‌دهنده، گردآوری دستی را اجرا کنید. مرکز کارها سابقهٔ اجرا را نشان می‌دهد و مشاهده‌ها در آرشیو دیده می‌شوند. تحلیل قطعی بدون ارائه‌دهندهٔ هوش مصنوعی بیرونی قابل استفاده است.

در صورت خطا، تنظیمات پایگاه دادهٔ اختصاصی، دسترسی Redis و مجوز نوشتن در فضای ذخیره‌سازی را بررسی کنید. گزارش محلی هر مؤلفه در .kavosh/logs قرار دارد. وضعیت پذیرش هر گردش‌کار در [سند پذیرش عملیاتی](OPERATIONAL-RELEASE-ACCEPTANCE.md) ثبت می‌شود.

برای پشتیبان سازگار، سرپرست برنامه و دیگر فرایندهای نویسنده را متوقف کنید. برای بازیابی، پایگاه خالی و جداگانهٔ kavosh_restore و مسیر تازهٔ فضای ذخیره‌سازی را تعیین کنید.

```powershell
pwsh -NoProfile -File scripts/windows/backup.ps1 -ConfirmQuiesced -Path .kavosh/backups/owner-checkpoint
pwsh -NoProfile -File scripts/windows/restore.ps1 -Path .kavosh/backups/owner-checkpoint -StoragePath .kavosh/restore-storage -ConfirmRestore
```

[راهنمای پشتیبان و بازیابی](BACKUP-RESTORE.md) بررسی یکپارچگی و کنترل‌های پس از بازیابی را توضیح می‌دهد.
