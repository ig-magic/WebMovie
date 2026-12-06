import { Send } from "lucide-react";
import { siteName } from "@/lib/env";

export function Footer() {
  const name = siteName();
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <p className="footer-brand">
            <Send size={16} /> {name}
          </p>
          <p className="footer-note">Files are served from the connected Telegram channel. No public upload access.</p>
        </div>
        <p className="copyright">
          © {new Date().getFullYear()} {name}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
