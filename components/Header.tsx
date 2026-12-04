import Link from "next/link";
import { LibraryBig, ShieldCheck } from "lucide-react";

const siteName = process.env.NEXT_PUBLIC_SITE_NAME || "FileSathi";

export function Header() {
  return (
    <header className="site-header">
      <div className="container header-main">
        <Link href="/" className="brand" aria-label={`${siteName} home`}>
          <span className="brand-mark">
            <LibraryBig size={24} strokeWidth={1.9} />
          </span>
          <span>
            <span className="brand-name">{siteName}</span>
            <span className="brand-subtitle">Telegram File Library</span>
          </span>
        </Link>

        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/">Home</Link>
          <Link href="/?kind=video">Videos</Link>
          <Link href="/?kind=document">Documents</Link>
          <Link href="/?kind=audio">Audio</Link>
        </nav>

        <span className="header-badge">
          <ShieldCheck size={14} /> Private &amp; secure
        </span>
      </div>
    </header>
  );
}