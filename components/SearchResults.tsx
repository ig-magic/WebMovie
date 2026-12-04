import { Download, Link2, Play, SearchX } from "lucide-react";
import type { LibraryFile } from "@/lib/types";
import { FileGrid } from "./FileGrid";
import { CopyButton } from "./CopyButton";

export function SearchResults({ query, files }: { query: string; files: LibraryFile[] }) {
  const clean = query.trim();
  const encoded = encodeURIComponent(clean);
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://your-domain.vercel.app").replace(/\/$/, "");
  const downloadPath = `/${encoded}/download`;
  const streamPath = `/${encoded}/stream`;

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Search results</p>
          <h1>Results for “{clean}”</h1>
          <p>{files.length} {files.length === 1 ? "file" : "files"} found in your library</p>
        </div>
      </div>

      {clean && (
        <section className="endpoint-panel">
          <div className="endpoint-heading">
            <Link2 size={19} />
            <div>
              <h2>Direct query endpoints</h2>
              <p>These endpoints automatically select the best matching file.</p>
            </div>
          </div>
          <div className="endpoint-row">
            <span className="method get">GET</span>
            <Download size={16} />
            <code>{downloadPath}</code>
            <CopyButton value={`${siteUrl}${downloadPath}`} />
          </div>
          <div className="endpoint-row">
            <span className="method get">GET</span>
            <Play size={16} />
            <code>{streamPath}</code>
            <CopyButton value={`${siteUrl}${streamPath}`} />
          </div>
        </section>
      )}

      {files.length ? (
        <FileGrid files={files} />
      ) : (
        <div className="empty-state">
          <SearchX size={44} strokeWidth={1.5} />
          <h2>No matching files</h2>
          <p>Check the spelling or try a shorter file name.</p>
        </div>
      )}
    </>
  );
}