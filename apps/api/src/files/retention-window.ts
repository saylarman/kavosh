type HistoricalPolicy = { version: number; detachedRetentionDays: number };

export function evidenceRetentionWindow(
  detachedAt: Date | null,
  activeHold: boolean,
  policy: HistoricalPolicy | null,
  now: Date,
) {
  const retainUntil =
    detachedAt && policy
      ? new Date(
          detachedAt.getTime() + policy.detachedRetentionDays * 86_400_000,
        )
      : null;
  const state = activeHold
    ? "HELD"
    : !detachedAt
      ? "REFERENCED"
      : !retainUntil
        ? "NO_POLICY"
        : now < retainUntil
          ? "RETAINED"
          : "PERIOD_ELAPSED";
  return { state, policyVersion: policy?.version ?? null, retainUntil };
}
