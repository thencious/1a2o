"use client";

import { useEffect, useRef } from "react";

export function VisualAttachment({
  onAdd,
  onError,
}: {
  onAdd: (file: File) => void;
  onError: (message: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const source = useRef("sketch");
  function clear() {
    const el = canvas.current;
    if (!el) return;
    el.width = 720;
    el.height = 360;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, el.width, el.height);
    source.current = "sketch";
  }
  useEffect(() => {
    clear();
  }, []);
  async function capture() {
    let stream: MediaStream | undefined;
    const video = document.createElement("video");
    video.muted = true;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      video.srcObject = stream;
      await video.play();
      const el = canvas.current;
      if (!el) return;
      const ratio = Math.min(
        1,
        1920 / Math.max(video.videoWidth, video.videoHeight),
      );
      el.width = Math.max(1, Math.round(video.videoWidth * ratio));
      el.height = Math.max(1, Math.round(video.videoHeight * ratio));
      el.getContext("2d")?.drawImage(video, 0, 0, el.width, el.height);
      source.current = "screenshot";
    } catch (error) {
      if ((error as Error).name !== "NotAllowedError")
        onError((error as Error).message);
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }
  }
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const el = e.currentTarget,
      box = el.getBoundingClientRect();
    return [
      ((e.clientX - box.left) * el.width) / box.width,
      ((e.clientY - box.top) * el.height) / box.height,
    ] as const;
  }
  return (
    <div className="space-y-1 border-b p-2">
      <canvas
        ref={canvas}
        aria-label="Draw or annotate screenshot"
        className="block w-full touch-none rounded bg-white"
        onPointerDown={(e) => {
          const ctx = e.currentTarget.getContext("2d");
          if (!ctx) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          ctx.lineWidth = Math.max(3, e.currentTarget.width / 300);
          ctx.strokeStyle = "#e34563";
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(...point(e));
        }}
        onPointerMove={(e) => {
          if (drawing.current) {
            const ctx = e.currentTarget.getContext("2d");
            ctx?.lineTo(...point(e));
            ctx?.stroke();
          }
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
      />
      <div className="flex flex-wrap items-center gap-3">
        {!!navigator.mediaDevices?.getDisplayMedia && (
          <button type="button" onClick={() => void capture()}>
            Capture window or screen
          </button>
        )}
        <button type="button" onClick={clear}>
          Clear
        </button>
        <button
          type="button"
          onClick={() =>
            canvas.current?.toBlob((blob) => {
              if (blob)
                onAdd(
                  new File([blob], source.current + ".png", {
                    type: "image/png",
                  }),
                );
            })
          }
        >
          Attach image
        </button>
      </div>
    </div>
  );
}
