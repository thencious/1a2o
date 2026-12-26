import { createContext } from "react";

type ArtifactFile = {
  name: string;
  mime: string;
  data: string;
  preview?: string;
};
export const CodexArtifactContext = createContext<{
  read: (path: string) => Promise<ArtifactFile>;
  openFolder: (path: string) => Promise<void>;
} | null>(null);

export type MediaKind = "image" | "video" | "audio" | "pdf";

const formats = {
  image: /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i,
  video: /\.(?:mp4|webm|mov|m4v|ogv)$/i,
  audio: /\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i,
  pdf: /\.pdf$/i,
};
export function mediaKind(name: string, mime = ""): MediaKind | undefined {
  const file = name.split(/[?#]/, 1)[0];
  for (const kind of ["image", "video", "audio"] as const) {
    if (mime.startsWith(`${kind}/`)) return kind;
  }
  if (mime === "application/pdf") return "pdf";
  return (Object.keys(formats) as MediaKind[]).find((kind) =>
    formats[kind].test(file),
  );
}
export function fileName(path: string) {
  const name = path.split(/[\\/]/).pop() ?? "";
  try {
    return decodeURIComponent(name).split(/[\\/]/).pop() || "Attachment";
  } catch {
    return name || "Attachment";
  }
}
export function localFile(url: string) {
  if (/^(?:#|[/\\]{2}|(?![a-z]:[/\\])[a-z][\w+.-]*:)/i.test(url)) return false;
  return previewableFile(url) || /\.[a-z0-9]{1,16}$/i.test(url);
}

// Files without an inline viewer can still be revealed in their folder.
export function previewableFile(url: string) {
  return (
    !!mediaKind(url) ||
    /\.(docx|pptx|xlsx|csv|md|txt|html|tsx?|jsx?|py|rs|go|java|cpp|c|h|css|json|toml|ya?ml|tex)(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?$/i.test(
      url,
    )
  );
}
