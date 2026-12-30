"use client";

import { useState } from "react";
import { rememberWorkbenchLink } from "@/lib/auth/workbench-return";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/spinner";

const fieldClass = "mt-2 w-full rounded-md border border-white/10 bg-[#111111] px-4 py-3 text-sm text-[#f5f5f5] outline-none transition focus:border-[#c0c0c0] focus:ring-2 focus:ring-[#c0c0c0]/20";

type AccountSettings = {
  identity: string;
  profile: { companySize: string; primaryApiType: string; cicdTool: string } | null;
};

export function OnboardingSurveyForm({ settings }: { settings?: AccountSettings } = {}) {
  const router = useRouter();
  const [companySize, setCompanySize] = useState(settings?.profile?.companySize ?? "");
  const [primaryApiType, setPrimaryApiType] = useState(settings?.profile?.primaryApiType ?? "");
  const [cicdTool, setCicdTool] = useState(settings?.profile?.cicdTool ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      const response = await fetch("/api/v1/user/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companySize, primaryApiType, cicdTool }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error || "Your answers could not be saved. Please try again.");
      }
      setSaved(true);
      if (!settings) {
        if (window.location.hash) rememberWorkbenchLink();
        router.replace("/workbench");
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your answers could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#050505] px-5 py-16 text-[#f5f5f5] sm:px-8">
      <section className="relative mx-auto max-w-xl rounded-xl border border-white/10 bg-[#141414]/90 p-5 shadow-xl shadow-black/30 sm:p-10">
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-[#c0c0c0]">{settings ? "DriftMap · Profile" : "DriftMap · quick setup"}</p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">{settings ? "Account settings" : "Make your contract reviews fit your team."}</h1>
        <p className="mt-3 text-sm leading-6 text-[#c0c0c0]">{settings ? settings.identity + " · Update your profile for aggregated product research." : "Three quick answers help us tailor onboarding. Your responses are used as aggregated product research and can be updated later."}</p>

        <form className="mt-8 space-y-6" onSubmit={submit} onChange={() => setSaved(false)}>
          <label className="block text-sm font-medium" htmlFor="company-size">
            Company size
            <select className={fieldClass} id="company-size" required value={companySize} onChange={(event) => setCompanySize(event.target.value)}>
              <option value="" disabled>Select team size</option>
              <option value="solo">Just me</option>
              <option value="2-10">2–10 people</option>
              <option value="11-50">11–50 people</option>
              <option value="51-200">51–200 people</option>
              <option value="201-1000">201–1,000 people</option>
              <option value="1000+">More than 1,000 people</option>
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="primary-api-type">
            Primary API type
            <select className={fieldClass} id="primary-api-type" required value={primaryApiType} onChange={(event) => setPrimaryApiType(event.target.value)}>
              <option value="" disabled>Select API type</option>
              <option value="rest">REST / JSON</option>
              <option value="graphql">GraphQL</option>
              <option value="grpc">gRPC</option>
              <option value="event-driven">Events / webhooks</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="cicd-tool">
            CI/CD tool
            <select className={fieldClass} id="cicd-tool" required value={cicdTool} onChange={(event) => setCicdTool(event.target.value)}>
              <option value="" disabled>Select your CI/CD tool</option>
              <option value="github-actions">GitHub Actions</option>
              <option value="gitlab-ci">GitLab CI</option>
              <option value="circleci">CircleCI</option>
              <option value="jenkins">Jenkins</option>
              <option value="azure-devops">Azure DevOps</option>
              <option value="other">Other / not using CI yet</option>
            </select>
          </label>

          {error && <p className="rounded-md border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200" role="alert">{error}</p>}
          {saved && (
            <p className="text-sm text-emerald-300 ui-spinner-inline" role="status">
              {!settings && <Spinner variant="flow" size={12} />}
              <span>{settings ? "Profile saved." : "Saved. Opening your Workbench…"}</span>
            </p>
          )}
          <button className="w-full rounded-md btn-geist-primary px-5 py-3.5 text-sm font-semibold text-[#171321] transition inline-flex items-center justify-center gap-2 disabled:cursor-wait disabled:opacity-60" disabled={saving} aria-busy={saving} type="submit">
            {saving && <Spinner variant="flow" size={12} />}
            <span>{saving ? "Saving…" : settings ? "Save changes" : "Continue to Workbench"}</span>
          </button>
        </form>
      </section>
    </main>
  );
}
