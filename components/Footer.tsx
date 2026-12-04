import { Send } from "lucide-react";

const siteName = process.env.NEXT_PUBLIC_SITE_NAME || "FileSathi";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <p className="footer-brand"><Send size={16} /> {siteName}</p>
          <p className="footer-note">Files are served from the connected Telegram channel. No public upload access.</p>
        </div>
        <p className="copyright">© {new Date().getFullYear()} {siteName}. All rights reserved.</p>
      </div>
    </footer>
  );
}
