type CapabilityState =
  | "SUPPORTED"
  | "UNSUPPORTED"
  | "PERMISSION_REQUIRED"
  | "TEMPORARILY_UNAVAILABLE"
  | "UNKNOWN";

const states = {
  S: "SUPPORTED",
  N: "UNSUPPORTED",
  P: "PERMISSION_REQUIRED",
  T: "TEMPORARILY_UNAVAILABLE",
  U: "UNKNOWN",
} as const satisfies Record<string, CapabilityState>;

// States describe Kavosh's available operations, including permission gates.
// Provider interfaces that Kavosh has yet to integrate stay unavailable.
const catalogue = {
  profileMetadata: ["S", "T", "S"],
  description: ["P", "T", "T"],
  profileImages: ["T", "T", "T"],
  historicalContent: ["N", "T", "T"],
  incrementalContent: ["P", "T", "S"],
  webhooks: ["P", "T", "T"],
  text: ["P", "T", "P"],
  images: ["P", "T", "T"],
  video: ["P", "T", "T"],
  memberCounts: ["P", "U", "N"],
  viewCounts: ["U", "U", "T"],
  engagementMetrics: ["T", "U", "P"],
  hashtagOperations: ["N", "U", "T"],
  tokenRefresh: ["N", "N", "T"],
  screenshots: ["N", "U", "U"],
} as const;

export function providerCapabilities(provider: string) {
  const column =
    provider === "TELEGRAM"
      ? 0
      : provider === "TELEGRAM_MTPROTO"
        ? 1
        : provider === "INSTAGRAM"
          ? 2
          : undefined;
  return Object.entries(catalogue).map(([feature, statuses]) => ({
    feature,
    state: column === undefined ? states.U : states[statuses[column]],
  }));
}
