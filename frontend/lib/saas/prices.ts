// Supported currencies all have two minor-unit digits. Existing paise fields
// remain integer minor units. Provider test orders are still INR-only.
export const currencies = ["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SGD", "NZD", "CHF", "AED"] as const;
export type Cycle = "monthly" | "annual";

export function price(minor: number, currency = "INR") {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(minor / 100);
}

export function planPrice(plan: { id: string; currency: string; monthlyPaise: number; annualPaise: number }, cycle: Cycle) {
  const amount = cycle === "monthly" ? plan.monthlyPaise : plan.annualPaise;
  return plan.id !== "free" && !amount ? null : price(amount, plan.currency);
}
