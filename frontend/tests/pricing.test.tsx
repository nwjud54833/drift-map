import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Pricing } from "@/components/billing/pricing";
import { planPrice } from "@/lib/saas/prices";
import { labels, limitsSchema } from "@/lib/saas/policy";
import SignInPage from "@/app/signin/page";

const offer = {
  id: "pro", name: "Pro", currency: "USD", monthlyPaise: 1234, annualPaise: 10205,
  limits: limitsSchema.parse(Object.fromEntries(Object.keys(labels).map(key => [key, 8]))),
  features: { cloud: true, ci: true, promotion: true, reviews: false },
  selfServe: true, available: true,
};
describe("public pricing", () => {
  it("formats the configured amounts without inventing discounts or pricing quotes as free", () => {
    expect(planPrice(offer, "monthly")).toBe("$12.34");
    expect(planPrice(offer, "annual")).toBe("$102.05");
    expect(planPrice({ ...offer, monthlyPaise: 0 }, "monthly")).toBeNull();
    expect(planPrice({ ...offer, id: "free", monthlyPaise: 0 }, "monthly")).toBe("$0");
  });
  it("renders the allowance comparison, approval terms and guest sign-in destination", () => {
    const html = renderToStaticMarkup(<Pricing plans={[offer]} signedIn={false} manual mode="observe" />);
    for (const label of Object.values(labels)) expect(html).toContain(label);
    expect(html).toContain("$12.34");
    expect(html).toContain("Unavailable");
    expect(html).toContain("advisory");
    expect(html).toContain("/signin?returnTo=");
  });
  it("restricts pricing sign-in redirects to the billing selection", async () => {
    const valid = "/billing?cycle=annual&plan=pro#upgrade";
    for (const returnTo of [valid,"https://example.invalid","//example.invalid",valid+"?next=other"]) {
      const result = await SignInPage({ searchParams: Promise.resolve({ returnTo }) });
      expect(result.props.callbackUrl).toBe(returnTo === valid ? valid : undefined);
    }
  });
});
