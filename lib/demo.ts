import type { LibraryFile, LibraryStats } from "./types";

export const demoFiles: LibraryFile[] = [
  {
    id: 1,
    channelId: "demo",
    messageId: 101,
    fileId: "demo-video-1",
    fileName: "DElEd-Complete-Video-Course.mp4",
    title: "D.El.Ed Complete Video Course",
    caption: "Full course video • Demo item",
    mimeType: "video/mp4",
    fileSize: 284 * 1024 * 1024,
    duration: 5420,
    width: 1280,
    height: 720,
    kind: "video",
    createdAt: "2026-11-28T10:30:00.000Z"
  },
  {
    id: 2,
    channelId: "demo",
    messageId: 102,
    fileId: "demo-document-1",
    fileName: "Bihar-STET-Previous-Year-Paper.pdf",
    title: "Bihar STET Previous Year Paper",
    caption: "PDF document • Demo item",
    mimeType: "application/pdf",
    fileSize: 8.4 * 1024 * 1024,
    kind: "document",
    createdAt: "2026-11-25T08:15:00.000Z"
  },
  {
    id: 3,
    channelId: "demo",
    messageId: 103,
    fileId: "demo-video-2",
    fileName: "Child-Development-Pedagogy-Class-01.mp4",
    title: "Child Development & Pedagogy — Class 01",
    caption: "Video lesson • Demo item",
    mimeType: "video/mp4",
    fileSize: 146 * 1024 * 1024,
    duration: 3264,
    width: 1920,
    height: 1080,
    kind: "video",
    createdAt: "2026-11-21T13:45:00.000Z"
  },
  {
    id: 4,
    channelId: "demo",
    messageId: 104,
    fileId: "demo-document-2",
    fileName: "Teaching-Aptitude-Notes.pdf",
    title: "Teaching Aptitude — Complete Notes",
    caption: "PDF notes • Demo item",
    mimeType: "application/pdf",
    fileSize: 4.2 * 1024 * 1024,
    kind: "document",
    createdAt: "2026-11-18T09:00:00.000Z"
  },
  {
    id: 5,
    channelId: "demo",
    messageId: 105,
    fileId: "demo-audio-1",
    fileName: "General-Science-Revision.mp3",
    title: "General Science Revision Audio",
    caption: "Audio lesson • Demo item",
    mimeType: "audio/mpeg",
    fileSize: 38 * 1024 * 1024,
    duration: 2710,
    kind: "audio",
    createdAt: "2026-11-14T11:20:00.000Z"
  },
  {
    id: 6,
    channelId: "demo",
    messageId: 106,
    fileId: "demo-document-3",
    fileName: "Important-Questions-2027.docx",
    title: "Important Questions 2027",
    caption: "Word document • Demo item",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fileSize: 1.8 * 1024 * 1024,
    kind: "document",
    createdAt: "2026-11-10T07:30:00.000Z"
  }
];

export const demoStats: LibraryStats = {
  total: demoFiles.length,
  videos: demoFiles.filter((file) => file.kind === "video").length,
  documents: demoFiles.filter((file) => file.kind === "document").length,
  audio: demoFiles.filter((file) => file.kind === "audio").length,
  totalSize: demoFiles.reduce((total, file) => total + (file.fileSize || 0), 0)
};