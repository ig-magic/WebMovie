import { CalendarDays, Download, FileText, Layers, Music2, Play, Video } from "lucide-react";
import type { LibraryFile } from "@/lib/types";
import { fileExtension, formatBytes, formatDate, formatDuration } from "@/lib/format";

const kindIcon = {
  video: Video,
  document: FileText,
  audio: Music2,
  other: FileText
};

export function FileCard({ file }: { file: LibraryFile }) {
  const Icon = kindIcon[file.kind] || FileText;
  const duration = formatDuration(file.duration);
  const canStream = file.kind === "video" || file.kind === "audio";

  return (
    <article className="file-card">
      <div className="thumbnail-wrap">
        {/* The thumbnail endpoint never exposes the Telegram bot token. */}
        <img
          src={`/api/files/${file.id}/thumbnail`}
          alt=""
          className="thumbnail"
          loading="lazy"
        />
        <span className={`kind-badge ${file.kind}`}>
          <Icon size={13} /> {file.kind}
        </span>
        {file.partCount && file.partCount > 1 && (
          <span className="parts-badge"><Layers size={12} /> {file.partCount} chunks</span>
        )}
        {duration && <span className="duration-badge">{duration}</span>}
        <span className="extension-badge">{fileExtension(file.fileName)}</span>
      </div>

      <div className="file-content">
        <h3 title={file.title}>{file.title}</h3>
        <p className="file-name" title={file.fileName}>{file.fileName}</p>
        <div className="file-meta">
          <span>{formatBytes(file.fileSize)}</span>
          <span><CalendarDays size={13} /> {formatDate(file.createdAt)}</span>
        </div>
        <div className="file-actions">
          {canStream ? (
            <a className="button button-secondary" href={`/api/files/${file.id}/stream`}>
              <Play size={16} /> Stream
            </a>
          ) : (
            <a className="button button-secondary" href={`/api/files/${file.id}/stream`}>
              <FileText size={16} /> Open
            </a>
          )}
          <a className="button button-primary" href={`/api/files/${file.id}/download`}>
            <Download size={16} /> Download
          </a>
        </div>
      </div>
    </article>
  );
}