import Link from "next/link";
import { LibraryBig, ShieldCheck } from "lucide-react";
import { siteName } from "@/lib/env";

export function Header() {
  const name = siteName();
  return (
    <header className="site-header">
      <div className="container header-main">
        <Link href="/" className="brand" aria-label={`${name} home`}>
          <span className="brand-mark">
            <LibraryBig size={22} strokeWidth={1.9} />
          </span>
          <span>
            <span className="brand-name">{name}</span>
            <span className="brand-subtitle">Telegram File Library</span>
          </span>
        </Link>

        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/">Home</Link>
        </nav>

        <span className="header-badge">
          <ShieldCheck size={14} /> Private &amp; secure
        </span>
      </div>
    </header>
  );
}
