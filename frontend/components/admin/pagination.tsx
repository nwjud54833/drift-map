import Link from "next/link";

export interface AdminPaginationProps {
  basePath: string;
  page: number;
  pageSize: number;
  totalCount: number;
  extraParams?: Record<string, string>;
}

function buildPageHref(
  basePath: string,
  page: number,
  pageSize: number,
  extraParams?: Record<string, string>,
): string {
  const params = new URLSearchParams();
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (value) params.set(key, value);
    }
  }
  params.set("page", String(page));
  if (pageSize !== 25) params.set("pageSize", String(pageSize));
  return `${basePath}?${params.toString()}`;
}

export function AdminPagination({
  basePath,
  page,
  pageSize,
  totalCount,
  extraParams,
}: AdminPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3 font-mono text-xs text-[#9496A1]"
    >
      <span>
        Showing {startRow}–{endRow} of {totalCount} (page {page} of {totalPages}, max {pageSize}/page)
      </span>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link
            href={buildPageHref(basePath, page - 1, pageSize, extraParams)}
            className="btn-geist-secondary rounded-lg px-3 py-1.5 text-xs text-white"
          >
            Previous
          </Link>
        ) : (
          <span className="rounded-lg border border-white/[0.06] px-3 py-1.5 text-xs text-[#5E606E]">
            Previous
          </span>
        )}
        {page < totalPages ? (
          <Link
            href={buildPageHref(basePath, page + 1, pageSize, extraParams)}
            className="btn-geist-secondary rounded-lg px-3 py-1.5 text-xs text-white"
          >
            Next
          </Link>
        ) : (
          <span className="rounded-lg border border-white/[0.06] px-3 py-1.5 text-xs text-[#5E606E]">
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
