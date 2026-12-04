const features = {
  profileMetadata: ["فرادادهٔ نمایه", "Profile metadata"],
  description: ["توضیحات یا زندگی‌نامه", "Description or bio"],
  profileImages: ["تصاویر نمایه", "Profile images"],
  historicalContent: ["محتوای تاریخی", "Historical content"],
  incrementalContent: ["گردآوری تدریجی", "Incremental collection"],
  webhooks: ["وب‌هوک", "Webhooks"],
  text: ["متن", "Text"],
  images: ["تصاویر", "Images"],
  video: ["ویدیو", "Video"],
  memberCounts: ["تعداد اعضا", "Member counts"],
  viewCounts: ["تعداد بازدید", "View counts"],
  engagementMetrics: ["شاخص‌های تعامل", "Engagement metrics"],
  hashtagOperations: ["عملیات هشتگ ارائه‌دهنده", "Provider hashtag operations"],
  tokenRefresh: ["تمدید توکن", "Token refresh"],
  screenshots: ["تصویربرداری از صفحه", "Screenshots"],
} as const;

const states = {
  SUPPORTED: ["پشتیبانی می‌شود", "Supported"],
  UNSUPPORTED: ["پشتیبانی نمی‌شود", "Unsupported"],
  PERMISSION_REQUIRED: [
    "نیازمند مجوز ارائه‌دهنده",
    "Provider permission required",
  ],
  TEMPORARILY_UNAVAILABLE: ["فعلاً در دسترس نیست", "Currently unavailable"],
  UNKNOWN: ["تأیید نشده", "Unverified"],
} as const;

export type Capability = {
  feature: string;
  state: keyof typeof states;
};

export function ProviderCapabilities({
  capabilities,
  language,
}: {
  capabilities: Capability[];
  language: "fa" | "en";
}) {
  const index = language === "fa" ? 0 : 1;
  return (
    <details>
      <summary>
        {language === "fa" ? "قابلیت‌های ارائه‌دهنده" : "Provider capabilities"}
      </summary>
      <dl>
        {capabilities.map(({ feature, state }) => {
          if (!Object.hasOwn(features, feature)) return null;
          return (
            <div key={feature}>
              <dt>{features[feature as keyof typeof features][index]}</dt>
              <dd>{(states[state] ?? states.UNKNOWN)[index]}</dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}
