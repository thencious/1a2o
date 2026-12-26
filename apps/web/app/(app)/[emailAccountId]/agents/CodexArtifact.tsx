"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { useWorkspaceSession } from "@/components/WorkspaceSessions";
import {
  CodexArtifactContext,
  fileName,
  mediaKind,
  previewableFile,
} from "./artifact-files";
import { CodexMedia, OpenFolder } from "./CodexMedia";

export function CodexArtifact({
  path,
  label,
  inlineMedia = false,
}: {
  path: string;
  label?: React.ReactNode;
  inlineMedia?: boolean;
}) {
  if (!previewableFile(path))
    return <OpenFolder path={path} label={label || fileName(path)} />;
  return (
    <ArtifactPreview path={path} label={label} inlineMedia={inlineMedia} />
  );
}

function ArtifactPreview({
  path,
  label,
  inlineMedia,
}: {
  path: string;
  label?: React.ReactNode;
  inlineMedia: boolean;
}) {
  const files = useContext(CodexArtifactContext);
  const container = useRef<HTMLSpanElement>(null);
  const [request, setRequest] = useState(0);
  const [file, setFile] = useState<{
    url: string;
    name: string;
    mime: string;
    text?: string;
  }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!inlineMedia || !container.current || request) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        setRequest(1);
      }
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [inlineMedia, request]);
  useWorkspaceSession(
    container,
    files && request ? `${request}:${path}` : null,
    () => {
      let disposed = false;
      let url: string | undefined;
      setError("");
      setLoading(true);
      files!
        .read(path)
        .then((result) => {
          if (disposed) return;
          if (
            typeof result?.name !== "string" ||
            !result.name ||
            typeof result.mime !== "string" ||
            typeof result.data !== "string"
          ) {
            throw new Error("Incomplete file preview.");
          }
          const bytes = Uint8Array.from(atob(result.data), (ch) =>
            ch.charCodeAt(0),
          );
          const blob = new Blob([bytes], { type: result.mime });
          const text = /\.(csv|md|txt)$/i.test(result.name)
            ? new TextDecoder().decode(bytes.slice(0, 128_000))
            : undefined;
          url = URL.createObjectURL(blob);
          setFile({
            url,
            name: result.name,
            mime: result.mime,
            text: result.preview ?? text,
          });
        })
        .catch((e) => {
          if (!disposed) setError((e as Error).message);
        })
        .finally(() => {
          if (!disposed) setLoading(false);
        });
      return () => {
        disposed = true;
        if (url) URL.revokeObjectURL(url);
      };
    },
  );
  const kind = file && mediaKind(file.name, file.mime);
  if (file && kind)
    return (
      <span ref={container} className="contents">
        <CodexMedia
          key={file.url}
          src={file.url}
          path={path}
          name={file.name}
          kind={kind}
          alt={typeof label === "string" ? fileName(label) : undefined}
        />
      </span>
    );
  return (
    <span ref={container} className="inline-grid max-w-full gap-1 align-top">
      <button
        type="button"
        className="break-all text-left underline"
        onClick={() => {
          setRequest((previous) => (file ? 0 : previous + 1));
          setFile(undefined);
        }}
        disabled={loading}
      >
        {loading
          ? "Opening…"
          : error
            ? "Retry"
            : inlineMedia || mediaKind(path)
              ? fileName(path)
              : label || path}
      </button>
      {file && (
        <>
          <span className="flex flex-wrap items-center gap-1">
            <a
              href={file.url}
              download={file.name}
              className="text-xs underline"
            >
              Download {file.name}
            </a>
            <OpenFolder path={path} />
          </span>
          {file.text !== undefined && (
            <span className="max-h-60 overflow-auto whitespace-pre-wrap font-mono">
              {file.text}
            </span>
          )}
        </>
      )}
      {error && (
        <span className="flex flex-wrap items-center gap-2">
          <span role="alert">{error}</span>
          <OpenFolder path={path} />
        </span>
      )}
    </span>
  );
}
