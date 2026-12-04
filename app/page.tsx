import {
  Database,
  FileText,
  Files,
  HardDrive,
  Info,
  Layers,
  ShieldCheck,
  Sparkles,
  Video,
  Zap
} from "lucide-react";
import { SearchBar } from "@/components/SearchBar";
import { FileGrid } from "@/components/FileGrid";
import { Pagination } from "@/components/Pagination";
import { getStats, listFiles } from "@/lib/files";
import { isDemoMode } from "@/lib/db";
import { formatBytes } from "@/lib/format";
import Link from "next/link";

export const dynamic = "force-dynamic";

const validKinds = new Set(["all", "video", "document", "audio"]);

export default async function HomePage({
  searchParams
}: {
  searchParams: Promise<{ page?: string; kind?: string }>;
}) {
  const params = await searchParams;
  const requestedPage = Number.parseInt(params.page || "1", 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const kind = validKinds.has(params.kind || "all") ? params.kind || "all" : "all";
  const [{ files, total, totalPages }, stats] = await Promise.all([
    listFiles({ page, pageSize: 24, kind }),
    getStats()
  ]);
  const demo = isDemoMode();

  const tabs = [
    { id: "all", label: "All files" },
    { id: "video", label: "Videos" },
    { id: "document", label: "Documents" },
    { id: "audio", label: "Audio" }
  ];

  const statCards = [
    { label: "Total files", value: stats.total.toLocaleString("en-IN"), icon: Files, tone: "" },
    { label: "Videos", value: stats.videos.toLocaleString("en-IN"), icon: Video, tone: "video" },
    { label: "Documents", value: stats.documents.toLocaleString("en-IN"), icon: FileText, tone: "document" },
    { label: "Library size", value: formatBytes(stats.totalSize), icon: HardDrive, tone: "storage" }
  ];

  return (
    <main>
      <section className="hero">
        <div className="container hero-inner">
          <p className="hero-pill"><Sparkles size={14} /> Your private Telegram library</p>
          <h1>Everything in your channel.<br /><span>One search away.</span></h1>
          <p className="hero-description">
            Find videos, documents, notes, and more in a clean, fast library.
            Stream instantly or download without scrolling through Telegram.
          </p>
          <SearchBar />
          <div className="hero-hints">
            <span><ShieldCheck size={14} /> Private by design</span>
            <span><Zap size={14} /> Instant streaming</span>
            <span><Layers size={14} /> Large-file support</span>
          </div>
        </div>
      </section>

      <section className="stats-wrap" aria-label="Library statistics">
        <div className="container stats-grid">
          {statCards.map((stat) => {
            const Icon = stat.icon;
            return (
              <div className="stat" key={stat.label}>
                <span className={`stat-icon ${stat.tone}`}><Icon size={21} strokeWidth={1.9} /></span>
                <span className="stat-copy">
                  <span className="stat-value">{stat.value}</span>
                  <span className="stat-label">{stat.label}</span>
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="container main-content">
        {demo && (
          <div className="demo-banner">
            <Info size={18} />
            <div>
              <strong>Demo library:</strong> these are sample files. Add your Telegram
              credentials to display real channel files, or configure MongoDB/PostgreSQL
              for a persistent metadata index.
            </div>
          </div>
        )}

        <div className="section-heading">
          <div>
            <h2>{kind === "all" ? "Latest uploads" : `${kind[0].toUpperCase()}${kind.slice(1)} library`}</h2>
            <p>{total.toLocaleString("en-IN")} {total === 1 ? "file" : "files"} ready to watch or download</p>
          </div>
          <div className="filter-tabs" aria-label="Filter files">
            {tabs.map((tab) => (
              <Link
                key={tab.id}
                href={tab.id === "all" ? "/" : `/?kind=${tab.id}`}
                className={kind === tab.id ? "active" : ""}
              >
                {tab.label}
              </Link>
            ))}
          </div>
        </div>

        <FileGrid files={files} />
        <Pagination page={page} totalPages={totalPages} kind={kind} />

        {!demo && stats.total === 0 && (
          <div className="demo-banner" style={{ marginTop: 24 }}>
            <Database size={18} />
            <div>
              <strong>Your library is ready.</strong> Add the bot as a channel admin,
              configure the webhook, then post a file in your channel. New posts will
              appear here automatically.
            </div>
          </div>
        )}

        <div className="feature-list">
          <span><ShieldCheck size={14} /> Credentials stay on the server</span>
          <span><Zap size={14} /> Range streaming supported</span>
          <span><Database size={14} /> Telegram message-ID links</span>
        </div>
      </div>
    </main>
  );
}