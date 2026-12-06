import { FolderOpen } from "lucide-react";
import type { LibraryFile } from "@/lib/types";
import { FileCard } from "./FileCard";

export function FileGrid({ files }: { files: LibraryFile[] }) {
  if (!files.length) {
    return (
      <div className="empty-state">
        <FolderOpen size={42} strokeWidth={1.5} />
        <h3>No files found</h3>
        <p>Try another search, or add a file to the connected Telegram channel.</p>
      </div>
    );
  }

  return (
    <div className="file-grid">
      {files.map((file) => (
        <FileCard key={file.id} file={file} />
      ))}
    </div>
  );
}
