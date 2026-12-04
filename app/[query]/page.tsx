import type { Metadata } from "next";
import { SearchBar } from "@/components/SearchBar";
import { SearchResults } from "@/components/SearchResults";
import { searchFiles } from "@/lib/files";

export const dynamic = "force-dynamic";

function decodeQuery(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ query: string }>;
}): Promise<Metadata> {
  const { query } = await params;
  return { title: `Search: ${decodeQuery(query)}` };
}

export default async function QueryPage({
  params
}: {
  params: Promise<{ query: string }>;
}) {
  const { query: rawQuery } = await params;
  const query = decodeQuery(rawQuery).trim();
  const files = query ? await searchFiles(query, 100) : [];

  return (
    <main className="container main-content">
      <div className="search-page-bar">
        <SearchBar initialQuery={query} />
      </div>
      <SearchResults query={query || rawQuery} files={files} />
    </main>
  );
}
