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
  return <AuthPage mode="signin" errorCode={errorCode ?? null} />;
}
