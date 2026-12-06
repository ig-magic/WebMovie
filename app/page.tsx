import { Database, FileText, Files, HardDrive, Info, Layers, Search, ShieldCheck, Sparkles, Video, Zap } from "lucide-react";
import Link from "next/link";
import { SearchBar } from "@/components/SearchBar";
import { FileGrid } from "@/components/FileGrid";
import { Pagination } from "@/components/Pagination";
import { getStats, listFiles } from "@/lib/files";
import { isUnconfigured, showHomepageLibrary } from "@/lib/env";
import { formatBytes } from "@/lib/format";

export const dynamic = "force-dynamic";

const validKinds = new Set(["all", "video", "document", "audio"]);

function HeroSection() {
  return (
    <section className="hero">
      <div className="container hero-inner">
        <p className="hero-pill">
          <Sparkles size={14} /> Your private Telegram library
        </p>
        <h1>
          Everything in your channel.
          <br />
          <span>One search away.</span>
        </h1>
        <p className="hero-description">
          Search for a file or video by name to stream it instantly or download it. Actual
          files stay on Telegram — the site only resolves your search to the right message and
          hands you a stream/download link.
        </p>
        <SearchBar autoFocus />
        <div className="hero-hints">
          <span>
            <ShieldCheck size={14} /> Private by design
          </span>
          <span>
            <Zap size={14} /> Instant streaming
          </span>
          <span>
            <Layers size={14} /> Large-file support
          </span>
        </div>
      </div>
    </section>
  );
}

export default async function HomePage({
  searchParams
}: {
  searchParams: Promise<{ page?: string; kind?: string }>;
}) {
  const showLibrary = showHomepageLibrary();
  const unconfigured = isUnconfigured();

  // The homepage only lists/queries the whole library when explicitly turned
  // on (HOMEPAGE_SHOW_LIBRARY=true). By default it stays a lightweight
  // search landing page: no file/video listing, no stats query, nothing that
  // can be slow or fail.
  if (!showLibrary) {
    return (
      <main>
        <HeroSection />
        <div className="container main-content">
          {unconfigured && (
            <div className="notice-banner">
              <Info size={18} />
              <div>
                <strong>Setup needed:</strong> add your Telegram bot/API credentials (and
                MongoDB, if you want indexed search) to environment variables, then post a file
                in your channel.
              </div>
            </div>
          )}

          <div className="empty-state">
            <Search size={42} strokeWidth={1.5} />
            <h3>Start with a search</h3>
            <p>Type a file or video name above to find it and get a stream/download link.</p>
          </div>

          <div className="feature-list">
            <span>
              <ShieldCheck size={14} /> Credentials stay on the server
            </span>
            <span>
              <Zap size={14} /> Range streaming supported
            </span>
            <span>
              <Database size={14} /> Telegram message-ID links
            </span>
          </div>
        </div>
      </main>
    );
  }

  const params = await searchParams;
  const requestedPage = Number.parseInt(params.page || "1", 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const kind = validKinds.has(params.kind || "all") ? params.kind || "all" : "all";
  const [{ files, total, totalPages }, stats] = await Promise.all([
    listFiles({ page, pageSize: 24, kind }),
    getStats()
  ]);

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
      <HeroSection />

      <section className="stats-wrap" aria-label="Library statistics">
        <div className="container stats-grid">
          {statCards.map((stat) => {
            const Icon = stat.icon;
            return (
              <div className="stat" key={stat.label}>
                <span className={`stat-icon ${stat.tone}`}>
                  <Icon size={21} strokeWidth={1.9} />
                </span>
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
        {unconfigured && (
          <div className="notice-banner">
            <Info size={18} />
            <div>
              <strong>Setup needed:</strong> add your Telegram bot/API credentials (and MongoDB,
              if selected) to environment variables to display real channel files.
            </div>
          </div>
        )}

        <div className="section-heading">
          <div>
            <h2>{kind === "all" ? "Latest uploads" : `${kind[0].toUpperCase()}${kind.slice(1)} library`}</h2>
            <p>
              {total.toLocaleString("en-IN")} {total === 1 ? "file" : "files"} ready to watch or download
            </p>
          </div>
          <div className="filter-tabs" aria-label="Filter files">
            {tabs.map((tab) => (
              <Link key={tab.id} href={tab.id === "all" ? "/" : `/?kind=${tab.id}`} className={kind === tab.id ? "active" : ""}>
                {tab.label}
              </Link>
            ))}
          </div>
        </div>

        <FileGrid files={files} />
        <Pagination page={page} totalPages={totalPages} kind={kind} />

        {!unconfigured && stats.total === 0 && (
          <div className="notice-banner" style={{ marginTop: 24 }}>
            <Database size={18} />
            <div>
              <strong>Your library is ready.</strong> Add the bot as a channel admin, configure
              the webhook, then post a file in your channel. New posts appear here automatically.
            </div>
          </div>
        )}

        <div className="feature-list">
          <span>
            <ShieldCheck size={14} /> Credentials stay on the server
          </span>
          <span>
            <Zap size={14} /> Range streaming supported
          </span>
          <span>
            <Database size={14} /> Telegram message-ID links
          </span>
        </div>
      </div>
    </main>
  );
}
