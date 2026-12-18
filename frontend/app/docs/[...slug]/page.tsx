import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocArticleView } from "@/components/developer/doc-article-view";
import { findDocArticle } from "@/lib/developer/docs-content";

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const article = findDocArticle(slug.join("/"));
  if (!article) return { title: "Guide Not Found | DriftMap" };
  return {
    title: `${article.title} | DriftMap Docs`,
    description: article.lead.slice(0, 155),
    alternates: { canonical: article.href },
  };
}

export default async function DocArticlePage({ params }: Props) {
  const { slug } = await params;
  const article = findDocArticle(slug.join("/"));
  if (!article) notFound();
  return <DocArticleView article={article} />;
}
