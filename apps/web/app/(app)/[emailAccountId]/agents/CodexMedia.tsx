"use client";

import { ImageViewerContent } from "@/components/ImageViewer";
import { useContext, useState } from "react";
import { cn } from "@/utils";
import {
  AudioLines,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Play,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  CodexArtifactContext,
  fileName,
  type MediaKind,
} from "./artifact-files";

const control =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [&_svg]:size-4";

export function OpenFolder({
  path,
  label,
}: {
  path: string;
  label?: React.ReactNode;
}) {
  const files = useContext(CodexArtifactContext);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!files) return null;
  return (
    <>
      <button
        type="button"
        className={
          label
            ? "inline-flex max-w-full items-center gap-1 break-all text-left underline [&_svg]:size-4 [&_svg]:shrink-0"
            : control
        }
        title={label ? `Show ${fileName(path)} in folder` : undefined}
        disabled={opening}
        onClick={async () => {
          setOpening(true);
          setFailed(false);
          try {
            await files.openFolder(path);
          } catch {
            setFailed(true);
          } finally {
            setOpening(false);
          }
        }}
      >
        <FolderOpen aria-hidden />
        {label || "Open folder"}
      </button>
      {failed && (
        <span role="alert" className="basis-full text-xs text-rose-400">
          Couldn’t open the containing folder.
        </span>
      )}
    </>
  );
}

type Props = {
  kind: MediaKind;
  src: string;
  name: string;
  path?: string;
  alt?: string;
};

export function CodexMedia({ kind, src, name, path, alt }: Props) {
  const title = fileName(name);
  const remote = /^https?:/i.test(src);
  const [failed, setFailed] = useState(false);
  const vector =
    kind === "image" &&
    (/\.svg$/i.test(title) || src.startsWith("data:image/svg+xml"));
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Preview ${title}`}
          className={cn(
            "relative my-1 inline-flex min-w-0 max-w-full items-center justify-center overflow-hidden rounded-md align-top focus-visible:ring-2 focus-visible:ring-ring",
            vector && "w-full",
          )}
        >
          {kind === "image" && !failed ? (
            // biome-ignore lint/correctness/useImageSize lint/performance/noImgElement: User media includes local blob URLs with unknown dimensions.
            <img
              src={src}
              alt={alt || title}
              loading={remote ? "lazy" : undefined}
              className={cn(
                "m-0 block max-h-96 max-w-full cursor-zoom-in object-contain",
                vector && "w-full",
              )}
              onError={() => setFailed(true)}
            />
          ) : kind === "video" && !failed ? (
            <>
              <video
                className="block max-h-96 max-w-full object-contain"
                src={src}
                muted
                playsInline
                preload="metadata"
                onError={() => setFailed(true)}
              />
              <span className="absolute rounded-full bg-black/60 p-3 text-white">
                <Play className="size-5 fill-current" aria-hidden />
              </span>
            </>
          ) : (
            <span className="inline-flex max-w-full items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs">
              {kind === "audio" ? (
                <AudioLines className="size-5 shrink-0" aria-hidden />
              ) : (
                <FileText className="size-5 shrink-0" aria-hidden />
              )}
              <span className="truncate">{title}</span>
              {kind === "audio" && (
                <Play className="size-3 shrink-0" aria-hidden />
              )}
            </span>
          )}
        </button>
      </DialogTrigger>
      {kind === "image" ? (
        <ImageViewerContent
          name={title}
          alt={alt}
          src={src}
          openOriginal={remote}
          tools={path && <OpenFolder path={path} />}
          closeLabel="Close preview"
        />
      ) : (
        <DialogContent
          unstyled
          hideCloseButton
          aria-describedby={undefined}
          className="fixed inset-0 z-50 m-auto flex h-fit max-h-[94dvh] w-fit min-w-[min(22rem,94vw)] max-w-[94vw] flex-col overflow-hidden rounded-xl border bg-background shadow-2xl"
        >
          <div className="flex shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1.5">
            <DialogTitle className="min-w-0 flex-1 truncate pl-1 text-sm font-medium">
              {title}
            </DialogTitle>
            {path && <OpenFolder path={path} />}
            <a
              href={src}
              download={remote ? undefined : title}
              target={remote ? "_blank" : undefined}
              rel="noopener noreferrer"
              title={remote ? "Open original" : "Download"}
              aria-label={remote ? "Open original" : `Download ${title}`}
              className={control}
            >
              {remote ? <ExternalLink aria-hidden /> : <Download aria-hidden />}
            </a>
            <DialogClose className={control} aria-label="Close preview">
              <X aria-hidden />
            </DialogClose>
          </div>
          <div className="flex min-h-0 min-w-0 items-center justify-center overflow-auto bg-black/10">
            {failed ? (
              <span className="p-6 text-sm text-muted-foreground">
                Preview unavailable for this file.
              </span>
            ) : kind === "video" ? (
              // biome-ignore lint/a11y/useMediaCaption: Conversation files do not provide a separate captions track.
              <video
                controls
                autoPlay
                playsInline
                src={src}
                className="block max-h-[calc(94dvh-3rem)] max-w-full"
                onError={() => setFailed(true)}
              />
            ) : kind === "audio" ? (
              // biome-ignore lint/a11y/useMediaCaption: Conversation recordings have no captions track.
              <audio
                controls
                autoPlay
                src={src}
                className="m-4 w-[min(30rem,80vw)]"
                onError={() => setFailed(true)}
              />
            ) : (
              <object
                type="application/pdf"
                aria-label={title}
                data={src}
                className="h-[80dvh] w-[min(60rem,94vw)]"
              >
                <a href={src} download={title}>
                  Download PDF
                </a>
              </object>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
