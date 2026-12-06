import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function Pagination({ page, totalPages, kind }: { page: number; totalPages: number; kind?: string }) {
  if (totalPages <= 1) return null;

  function href(target: number) {
    const params = new URLSearchParams();
    if (kind && kind !== "all") params.set("kind", kind);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/?${query}` : "/";
  }

  return (
    <nav className="pagination" aria-label="File pages">
      {page > 1 ? (
        <Link href={href(page - 1)} className="page-button">
          <ChevronLeft size={17} /> Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="page-status">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} className="page-button">
          Next <ChevronRight size={17} />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
