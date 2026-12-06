import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { siteName } from "@/lib/env";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${siteName()} — Telegram File Library`,
    template: `%s — ${siteName()}`
  },
  description: "Search, stream, and download files from your private Telegram channel."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="body-shell">
          <Header />
          {children}
          <Footer />
        </div>
      </body>
    </html>
  );
}
