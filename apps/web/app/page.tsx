import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>کاوش</h1>
      <p>سامانه هوشمند پایش و بررسی شبکه‌های اجتماعی</p>
      <nav aria-label="فضاهای کاوش">
        <Link href="/review">فضای بررسی</Link>
        <Link href="/management">فضای مدیریت</Link>
        <Link href="/sessions">نشست‌های کاربری</Link>
      </nav>
    </main>
  );
}
