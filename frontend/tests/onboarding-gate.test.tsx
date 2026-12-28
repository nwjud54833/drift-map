import { beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const findUserMock = vi.hoisted(() => vi.fn());
const redirectMock = vi.hoisted(() => vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findUnique: findUserMock } } }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/components/auth/workbench-session", () => ({ WorkbenchSession: () => null }));
vi.mock("@/components/driftmap/onboarding-survey-form", () => ({ OnboardingSurveyForm: () => null }));

import { rememberWorkbenchLink, resumeWorkbenchLink, workbenchSignIn } from "@/lib/auth/workbench-return";
import WorkbenchRoute from "@/app/workbench/page";
import OnboardingPage from "@/app/onboarding/page";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("onboarding session gate", () => {
  it("redirects signed-in users with incomplete surveys from Workbench", async () => {
    authMock.mockResolvedValue({ user: { id: "new-user" } });
    findUserMock.mockResolvedValue({ surveyCompleted: false });
    await expect(WorkbenchRoute({})).rejects.toThrow("redirect:/onboarding");
    expect(findUserMock).toHaveBeenCalledWith({ where: { id: "new-user" }, select: { surveyCompleted: true } });
  });

  it.each([null, { user: {} }])("redirects guests before querying workspace data", async (session) => {
    authMock.mockResolvedValue(session);
    await expect(WorkbenchRoute({})).rejects.toThrow("redirect:/signin?callbackUrl=%2Fworkbench");
    expect(findUserMock).not.toHaveBeenCalled();
  });

  it("fails closed if the user disappears after session verification", async () => {
    authMock.mockResolvedValue({ user: { id: "deleted" } });
    findUserMock.mockResolvedValue(null);
    await expect(WorkbenchRoute({})).rejects.toThrow("redirect:/signin?callbackUrl=%2Fworkbench");
  });

  it("only carries supported deep link fields through sign-in and onboarding", async () => {
    const options = { searchParams: Promise.resolve({
      review: "z.example", view: "graph", focusPath: "/data/total", callbackUrl: "//example.org",
    }) };
    const fragment = "#view=graph&focusPath=%2Fdata%2Ftotal&review=z.example";
    authMock.mockResolvedValue(null);
    await expect(WorkbenchRoute(options)).rejects.toThrow("redirect:/signin?callbackUrl=%2Fworkbench" + fragment);
    authMock.mockResolvedValue({ user: { id: "new-user" } });
    findUserMock.mockResolvedValue({ surveyCompleted: false });
    await expect(WorkbenchRoute(options)).rejects.toThrow("redirect:/onboarding" + fragment);
  });

  it("renders the editor gate for the verified account after onboarding", async () => {
    authMock.mockResolvedValue({ user: { id: "returning" } });
    findUserMock.mockResolvedValue({ surveyCompleted: true });
    expect((await WorkbenchRoute({})).props.userId).toBe("returning");
  });

  it("requires sign-in to access onboarding and shows the survey to incomplete users", async () => {
    authMock.mockResolvedValue(null);
    await expect(OnboardingPage()).rejects.toThrow("redirect:/signin?callbackUrl=%2Fonboarding");

    authMock.mockResolvedValue({ user: { id: "new-user" } });
    findUserMock.mockResolvedValue({ surveyCompleted: false });
    expect(await OnboardingPage()).toBeTruthy();
  });
});

describe("Workbench link restoration", () => {
  it("resumes a VS Code fragment only once and only on the Workbench", () => {
    const store = new Map<string, string>();
    const storage = { setItem: store.set.bind(store), getItem: store.get.bind(store), removeItem: store.delete.bind(store) };
    vi.stubGlobal("window", { location: { hash: "#review=z.abc-1&next=https://example.org" } });
    vi.stubGlobal("sessionStorage", storage);
    try {
      rememberWorkbenchLink();
      expect(resumeWorkbenchLink()).toBe("/workbench#review=z.abc-1");
      expect(resumeWorkbenchLink()).toBeUndefined();
      window.location.hash = "#review=c.example&view=graph&focusPath=%2Fa";
      rememberWorkbenchLink();
      expect(resumeWorkbenchLink()).toBe("/workbench?view=graph&focusPath=%2Fa#review=c.example");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores redirect targets, malformed tokens and oversized payloads", () => {
    expect(workbenchSignIn({ callbackUrl: "//other.example", review: "c.https://other.example" }))
      .toBe("/signin?callbackUrl=%2Fworkbench");
    expect(workbenchSignIn({ review: "z." + "x".repeat(7000) })).toBe("/signin?callbackUrl=%2Fworkbench");
  });
});
