import { describe, expect, it } from "vitest";
import { FrameBudget } from "@/lib/motion/frame-budget";

describe("decorative network frame budget", () => {
  it("stays at full quality on a 50 Hz display", () => {
    const budget = new FrameBudget();
    for (let i = 0; i < 600; i++) budget.sample(20);
    expect(budget.quality).toBe("full");
  });

  it("forgets interrupted and isolated poor frames", () => {
    const budget = new FrameBudget();
    budget.sample(1900);
    budget.resetWindow();
    budget.sample(1500);
    for (let i = 0; i < 80; i++) budget.sample(16);
    budget.sample(1300);
    expect(budget.quality).toBe("full");
  });

  it("lowers cost before falling back and preserves economy across visibility changes", () => {
    const budget = new FrameBudget();
    for (let i = 0; i < 70; i++) budget.sample(40);
    expect(budget.quality).toBe("economy");
    budget.resetWindow();
    for (let i = 0; i < 180; i++) budget.sample(35);
    expect(budget.quality).toBe("economy");
    // One complete 1.25 s window at 20 fps is insufficient to disable WebGL.
    for (let i = 0; i < 25; i++) budget.sample(50);
    expect(budget.quality).toBe("economy");
    for (let i = 0; i < 25; i++) budget.sample(50);
    expect(budget.quality).toBe("static");
  });
});
