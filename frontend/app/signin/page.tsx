import { AuthPage } from "@/components/auth/auth-page";
import { SEO_METADATA } from "@/lib/seo/metadata";

export const metadata = SEO_METADATA.signIn;

export default async function SignInPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : undefined;
  const rawError = resolved?.error;
  const errorCode = Array.isArray(rawError) ? rawError[0] : rawError;
  const target = resolved?.returnTo;
  const pricingReturn = typeof target === "string" &&
    /^\/billing\?cycle=(monthly|annual)&plan=[a-z][a-z0-9_-]{0,47}#upgrade$/.test(target) ? target : undefined;
  const rawCallback = Array.isArray(resolved?.callbackUrl) ? resolved.callbackUrl[0] : resolved?.callbackUrl;
  const developerReturn = typeof rawCallback === "string" &&
    rawCallback.length <= 1024 &&
    !rawCallback.includes("\\") &&
    !rawCallback.startsWith("//") &&
    (/^\/settings\/developer-access$/.test(rawCallback) ||
      /^\/auth\/developer(?:\?[A-Za-z0-9._~:/?&=%+\-\[\]]*)?$/.test(rawCallback))
    ? rawCallback
    : undefined;
  return <AuthPage callbackUrl={pricingReturn ?? developerReturn} mode="signin" errorCode={errorCode ?? null} />;
}
