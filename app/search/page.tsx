import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SearchBar } from "@/components/SearchBar";
import { SearchResults } from "@/components/SearchResults";
import { searchFiles } from "@/lib/files";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search files" };

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();
  if (!query) redirect("/");
  const files = await searchFiles(query, 100);

  return (
    <main className="container main-content">
      <div className="search-page-bar">
        <SearchBar initialQuery={query} />
      </div>
      <SearchResults query={query} files={files} />
    </main>
  );
}
