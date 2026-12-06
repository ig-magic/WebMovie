"use client";

import { LoaderCircle, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import type { LibraryFile } from "@/lib/types";
import { formatBytes } from "@/lib/format";

function searchPath(query: string): string {
  return `/${encodeURIComponent(query.trim())}`;
}

export function SearchBar({
  initialQuery = "",
  autoFocus = false
}: {
  initialQuery?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<LibraryFile[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => setQuery(initialQuery), [initialQuery]);

  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(clean)}&limit=6`, {
          signal: controller.signal
        });
        if (!response.ok) throw new Error("Search failed");
        const data = (await response.json()) as { files: LibraryFile[] };
        setResults(data.files);
        setOpen(true);
      } catch (error) {
        if ((error as Error).name !== "AbortError") setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 260);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  function goToSearch() {
    const clean = query.trim();
    if (!clean) return;
    setOpen(false);
    router.push(searchPath(clean));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    goToSearch();
  }

  return (
    <div className="search-wrap" ref={wrapperRef}>
      <form className="search-form" onSubmit={onSubmit} role="search">
        <Search className="search-icon" size={22} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
          placeholder="Search videos, PDFs, notes, documents…"
          aria-label="Search files"
          autoFocus={autoFocus}
          autoComplete="off"
        />
        <button type="submit">Search</button>
      </form>

      {open && query.trim().length >= 2 && (
        <div className="search-dropdown">
          {loading && (
            <div className="search-state">
              <LoaderCircle className="spin" size={17} /> Searching…
            </div>
          )}
          {!loading && results.length === 0 && <div className="search-state">No matching files found</div>}
          {!loading &&
            results.map((file) => (
              <Link key={file.id} href={searchPath(file.title)} className="search-result" onClick={() => setOpen(false)}>
                <span className={`result-dot ${file.kind}`} />
                <span className="result-copy">
                  <strong>{file.title}</strong>
                  <small>
                    {file.fileName} · {formatBytes(file.fileSize)}
                  </small>
                </span>
                <span className="result-kind">{file.kind}</span>
              </Link>
            ))}
          {!loading && results.length > 0 && (
            <button type="button" className="search-all" onClick={goToSearch}>
              View all results for “{query.trim()}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
