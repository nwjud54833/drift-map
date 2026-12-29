import type { Metadata } from "next";

type SeoPage = {
  title: string;
  description: string;
  canonical: string;
  noIndex?: boolean;
};

export function pageMetadata({ title, description, canonical, noIndex = false }: SeoPage): Metadata {
  const image = {
    url: "/opengraph-image",
    width: 1200,
    height: 630,
    alt: "DriftMap API contract review with breaking, warning, safe, and informational findings",
  };

  return {
    title,
    description,
    alternates: { canonical },
    robots: { index: !noIndex, follow: true },
    openGraph: {
      type: "website",
      siteName: "DriftMap",
      title,
      description,
      url: canonical,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

export const SEO_METADATA = {
  home: pageMetadata({
    title: "DriftMap API Contract Testing",
    description: "Compare JSON payloads and OpenAPI 3.0 or 3.1 contracts. DriftMap infers schemas, classifies compatibility changes, and supports browser review and CI.",
    canonical: "/",
  }),
  pricing: pageMetadata({
    title: "Plans & Pricing | DriftMap",
    description: "Compare DriftMap cloud workspaces, API contract comparisons, storage and CI allowances. Request a monthly or annual plan.",
    canonical: "/pricing",
  }),
  workbench: pageMetadata({
    title: "API Contract Workbench | DriftMap",
    description: "Compare JSON samples or OpenAPI 3.0 or 3.1 documents, inspect inferred contracts, and review breaking, warning, safe, and informational findings.",
    canonical: "/workbench",
    noIndex: true,
  }),
  onboarding: pageMetadata({
    title: "Workspace Setup | DriftMap",
    description: "Set up your DriftMap workspace by sharing your company size, primary API type, and CI/CD tool.",
    canonical: "/onboarding",
    noIndex: true,
  }),
  contractAtlas: pageMetadata({
    title: "Contract Atlas | DriftMap",
    description: "Open the DriftMap contract workbench to compare JSON payload samples and OpenAPI 3.0 or 3.1 documents.",
    canonical: "/workbench",
    noIndex: true,
  }),
  signIn: pageMetadata({
    title: "Sign In | DriftMap",
    description: "Sign in with Google or GitHub to open the DriftMap Workbench and access local and cloud workspaces.",
    canonical: "/signin",
    noIndex: true,
  }),
  signUp: pageMetadata({
    title: "Create Account | DriftMap",
    description: "Create a DriftMap account to enable cloud workspace sync for API contract reviews.",
    canonical: "/signup",
    noIndex: true,
  }),
  privacy: pageMetadata({
    title: "Privacy Policy | DriftMap",
    description: "Learn how DriftMap handles browser data, Google and GitHub sign-in, synced workspaces, and onboarding survey responses.",
    canonical: "/privacy",
  }),
  terms: pageMetadata({
    title: "Terms of Service | DriftMap",
    description: "Read the terms for using DriftMap API contract review and team CI services.",
    canonical: "/terms",
  }),
  docs: pageMetadata({
    title: "Developer Documentation | DriftMap",
    description: "Guides, CLI reference, private SDK documentation, API contracts, and CI integrations for DriftMap.",
    canonical: "/docs",
  }),
  docsPlayground: pageMetadata({
    title: "Contract Diff Playground | DriftMap Docs",
    description: "Compare JSON samples and OpenAPI 3.0 or 3.1 YAML directly in your browser with custom rule overrides.",
    canonical: "/docs/playground",
  }),
  docsApiReference: pageMetadata({
    title: "Public & M2M API Reference | DriftMap Docs",
    description: "OpenAPI 3.0.3 reference and Postman collection for DriftMap public health and bearer-token endpoints.",
    canonical: "/docs/api-reference",
  }),
  docsIntegrations: pageMetadata({
    title: "CI & Webhook Integrations | DriftMap Docs",
    description: "Integrate DriftMap with GitHub Actions, GitLab CI, Bitbucket, Jenkins, Azure, CircleCI, Slack, and Discord.",
    canonical: "/docs/integrations",
  }),
} satisfies Record<"home" | "pricing" | "workbench" | "onboarding" | "contractAtlas" | "signIn" | "signUp" | "privacy" | "terms" | "docs" | "docsPlayground" | "docsApiReference" | "docsIntegrations", Metadata>;
