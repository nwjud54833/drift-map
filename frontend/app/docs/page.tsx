import { notFound } from "next/navigation";
import { DocArticleView } from "@/components/developer/doc-article-view";
import { findDocArticle } from "@/lib/developer/docs-content";
import { SEO_METADATA } from "@/lib/seo/metadata";

export const metadata = SEO_METADATA.docs;

export default function DocsIndexPage() {
  const article = findDocArticle("");
  if (!article) notFound();
  return <DocArticleView article={article} showIndexCards />;
}
