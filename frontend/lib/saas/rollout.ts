// Server-only switches. Real payments cannot be activated by an environment variable.
export const dashboardEnabled = () => process.env.DRIFTMAP_BILLING_DASHBOARD !== "off";
export const manualEnabled = () => process.env.DRIFTMAP_MANUAL_SUBSCRIPTIONS !== "off";
export const recording = () => process.env.DRIFTMAP_USAGE_RECORDING !== "off";
export function quotaMode() {
  if (!recording()) return "off";
  switch (process.env.DRIFTMAP_QUOTAS) {
    case "off":
      return "off";
    case "enforce":
      return "enforce";
    default:
      return "observe";
  }
}
export const livePaymentsEnabled = false;
