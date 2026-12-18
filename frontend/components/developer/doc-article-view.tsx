import Link from "next/link";
import { findDocArticle, getAdjacentDocs, type DocArticle } from "@/lib/developer/docs-content";
import { CodeBlock } from "./code-block";

export function DocArticleView({ article, showIndexCards = false }: { article: DocArticle; showIndexCards?: boolean }) {
  const { prev, next } = getAdjacentDocs(article.slug);
  const related = article.relatedSlugs
    .map((slug) => findDocArticle(slug))
    .filter((entry): entry is DocArticle => Boolean(entry));

  return (
    <div className="dm-docs-article-layout">
      <article className="dm-docs-article">
        <nav className="dm-docs-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden>/</span>
          <Link href="/docs">Docs</Link>
          {article.slug && (
            <>
              <span aria-hidden>/</span>
              <span>{article.group}</span>
            </>
          )}
        </nav>

        <p className="dm-docs-kicker">{article.group}</p>
        <h1 className="dm-docs-title">{article.title}</h1>
        <p className="dm-docs-lead">{article.lead}</p>
        <p className="dm-docs-detail">{article.detail}</p>

        {article.toolLink && (
          <Link href={article.toolLink.href} className="dm-docs-cta">
            {article.toolLink.label} →
          </Link>
        )}

        {showIndexCards && (
          <section className="dm-docs-grid" aria-label="Developer tools">
            <Link href="/docs/playground" className="dm-docs-card">
              <h3>Interactive Playground</h3>
              <p>Run live JSON and OpenAPI 3.0 diffs in your browser with custom rule overrides.</p>
              <span className="dm-docs-card-meta">Offline · No account →</span>
            </Link>
            <Link href="/docs/api-reference" className="dm-docs-card">
              <h3>Public &amp; M2M API</h3>
              <p>Explore OpenAPI 3.0.3 specs, scoped bearer auth, error codes, and Postman downloads.</p>
              <span className="dm-docs-card-meta">5 endpoints →</span>
            </Link>
            <Link href="/docs/integrations" className="dm-docs-card">
              <h3>CI &amp; Webhooks</h3>
              <p>SHA-pinned GitHub Action, GitLab, Bitbucket, Jenkins, Azure, CircleCI, Slack, and Discord.</p>
              <span className="dm-docs-card-meta">10 templates →</span>
            </Link>
            <Link href="/docs/cli" className="dm-docs-card">
              <h3>CLI Reference</h3>
              <p>Use driftmap-cli locally or in CI with globs, rule configs, Markdown, and webhooks.</p>
              <span className="dm-docs-card-meta">Node.js 20+ →</span>
            </Link>
            <Link href="/docs/sdk/javascript" className="dm-docs-card">
              <h3>JS / TS SDK</h3>
              <p>Private local dual-module package with strict TypeScript types and zero-network diffing.</p>
              <span className="dm-docs-card-meta">driftmap-sdk-local →</span>
            </Link>
            <Link href="/docs/sdk/python" className="dm-docs-card">
              <h3>Python SDK</h3>
              <p>Private Python 3.10+ HTTPS baseline client with bounded retries and local CLI bridge.</p>
              <span className="dm-docs-card-meta">driftmap-client-local →</span>
            </Link>
          </section>
        )}

        {article.sections.map((section) => (
          <section key={section.id} id={section.id} className="dm-docs-section">
            <h2>{section.heading}</h2>
            {section.paragraphs?.map((text, index) => (
              <p key={index}>{text}</p>
            ))}
            {section.bullets && (
              <ul>
                {section.bullets.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            )}
            {section.callout && (
              <div className="dm-docs-callout" data-tone={section.callout.tone} role="note">
                <strong>{section.callout.title}</strong>
                <p>{section.callout.body}</p>
              </div>
            )}
            {section.code && (
              <CodeBlock code={section.code.code} language={section.code.language} label={section.code.label} />
            )}
            {section.table && (
              <div className="dm-docs-table-wrap">
                <table className="dm-docs-table">
                  <thead>
                    <tr>
                      {section.table.headers.map((header) => (
                        <th key={header}>{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}

        {related.length > 0 && (
          <section className="dm-docs-section" aria-label="Related guides">
            <h2>Related guides</h2>
            <div className="dm-docs-related">
              {related.map((entry) => (
                <Link key={entry.href} href={entry.href}>
                  {entry.title} →
                </Link>
              ))}
            </div>
          </section>
        )}

        <nav className="dm-docs-pager" aria-label="Article pagination">
          {prev ? (
            <Link href={prev.href}>
              <small>← Previous</small>
              <span>{prev.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={next.href}>
              <small>Next →</small>
              <span>{next.title}</span>
            </Link>
          ) : (
            <span />
          )}
        </nav>
      </article>

      {article.sections.length > 0 && (
        <aside className="dm-docs-toc" aria-label="On this page">
          <p>On this page</p>
          {article.sections.map((section) => (
            <a key={section.id} href={`#${section.id}`}>
              {section.heading}
            </a>
          ))}
        </aside>
      )}
    </div>
  );
}
