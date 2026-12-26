"use client";

import { Download, ExternalLink, Minus, Plus, X } from "lucide-react";
import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  fitImage,
  gesture,
  type Point,
  transformImage,
  wheelFactor,
} from "./image-zoom";
import styles from "./image-viewer.module.css";

type ImageProps = {
  src: string;
  name: string;
  alt?: string;
  tools?: ReactNode;
  closeLabel?: string;
  download?: string;
  onDownload?: () => void;
  openOriginal?: boolean;
};

export function ImagePreview({
  children,
  className,
  ...image
}: ImageProps & { children: ReactNode; className?: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={className ?? "block size-full cursor-zoom-in"}
          aria-label={`Preview ${image.name}`}
        >
          {children}
        </button>
      </DialogTrigger>
      <ImageViewerContent {...image} />
    </Dialog>
  );
}

// Inline images in message and editor frames use the whole app window,
// even when opened from a narrow Home panel.
export function useInlineImageViewer() {
  const [image, setImage] = useState<Pick<ImageProps, "name" | "src"> | null>(
    null,
  );
  return {
    showImage: setImage,
    imageViewer: image && (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) setImage(null);
        }}
      >
        <ImageViewerContent
          {...image}
          openOriginal={/^https?:/i.test(image.src)}
        />
      </Dialog>
    ),
  };
}

export function ImageViewerContent(props: ImageProps) {
  return (
    <DialogContent
      unstyled
      hideCloseButton
      aria-describedby={undefined}
      className={styles.dialog}
      onOpenAutoFocus={(event) => {
        if (!(event.currentTarget instanceof HTMLElement)) return;
        event.preventDefault();
        event.currentTarget
          .querySelector<HTMLElement>("[data-image-viewport]")
          ?.focus({ preventScroll: true });
      }}
    >
      <ImageSurface key={props.src} {...props} />
    </DialogContent>
  );
}

const origin = { x: 0, y: 0 };
const zoomStep = 1.25;

function ImageSurface({
  src,
  name,
  alt,
  tools,
  download,
  onDownload,
  openOriginal,
  closeLabel = "Close",
}: ImageProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const bounds = useRef({ width: 0, height: 0, imageWidth: 0, imageHeight: 0 });
  const pointers = useRef(new Map<number, Point>());
  const tap = useRef<Point | null>(null);
  const lastTap = useRef<(Point & { time: number }) | null>(null);
  const [view, setView] = useState(fitImage);
  const [failed, setFailed] = useState(false);

  const measure = useCallback(() => {
    const area = viewport.current;
    const photo = image.current;
    if (!area || !photo?.naturalWidth || !photo.naturalHeight) return;
    const { width, height } = area.getBoundingClientRect();
    if (!width || !height) return;
    const fit = Math.min(
      width / photo.naturalWidth,
      height / photo.naturalHeight,
    );
    const previous = bounds.current;
    const next = {
      width,
      height,
      imageWidth: photo.naturalWidth * fit,
      imageHeight: photo.naturalHeight * fit,
    };
    bounds.current = next;
    // Keep the same part of the photo in view when the phone rotates.
    if (previous.imageWidth) {
      const ratio = next.imageWidth / previous.imageWidth;
      setView((v) =>
        transformImage(
          { ...v, x: v.x * ratio, y: v.y * ratio },
          next,
          origin,
          origin,
          1,
        ),
      );
    }
  }, []);

  const move = useCallback((factor: number, from = origin, to = from) => {
    const size = bounds.current;
    if (size.imageWidth)
      setView((v) => transformImage(v, size, from, to, factor));
  }, []);

  useLayoutEffect(() => {
    const area = viewport.current;
    if (!area) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      move(
        wheelFactor(event.deltaY, event.deltaMode, event.ctrlKey),
        relativePoint(area, event),
      );
    };
    // React's passive wheel listener cannot stop trackpad pinch from zooming the page.
    area.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      area.removeEventListener("wheel", wheel);
    };
  }, [measure, move]);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const area = event.currentTarget;
    area.focus({ preventScroll: true });
    area.setPointerCapture(event.pointerId);
    const point = relativePoint(area, event);
    pointers.current.set(event.pointerId, point);
    tap.current = pointers.current.size === 1 ? point : null;
    if (!tap.current) lastTap.current = null;
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    if (!active.has(event.pointerId)) return;
    const point = relativePoint(event.currentTarget, event);
    if (
      tap.current &&
      Math.hypot(point.x - tap.current.x, point.y - tap.current.y) > 5
    ) {
      tap.current = lastTap.current = null;
    }
    const before = gesture(active.values());
    active.set(event.pointerId, point);
    const after = gesture(active.values());
    move(
      before.distance && after.distance ? after.distance / before.distance : 1,
      before.center,
      after.center,
    );
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const point = tap.current;
    tap.current = null;
    if (!point || event.type !== "pointerup") return;
    const last = lastTap.current;
    const time = event.timeStamp;
    if (
      last &&
      time - last.time < 350 &&
      Math.hypot(point.x - last.x, point.y - last.y) < 20
    ) {
      lastTap.current = null;
      if (view.scale === 1) move(2, point);
      else setView(fitImage);
    } else {
      lastTap.current = { ...point, time };
    }
  }

  const percent =
    view.scale < 1000
      ? `${Math.round(view.scale * 100)}%`
      : `${view.scale.toExponential(1)}×`;
  return (
    <>
      <div className={styles.toolbar}>
        <DialogTitle className={styles.title} title={name}>
          {name}
        </DialogTitle>
        {tools}
        <button
          type="button"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={view.scale === 1}
          onClick={() => move(1 / zoomStep)}
        >
          <Minus aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Reset zoom"
          title="Fit image"
          className={styles.reset}
          onClick={() => setView(fitImage)}
        >
          {percent}
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          title="Zoom in"
          disabled={failed}
          onClick={() => move(zoomStep)}
        >
          <Plus aria-hidden />
        </button>
        {onDownload ? (
          <button
            type="button"
            title="Download"
            aria-label={`Download ${name}`}
            onClick={onDownload}
          >
            <Download aria-hidden />
          </button>
        ) : (
          <a
            href={download ?? src}
            download={openOriginal ? undefined : name}
            target={openOriginal ? "_blank" : undefined}
            rel="noopener noreferrer"
            title={openOriginal ? "Open original" : "Download"}
            aria-label={openOriginal ? "Open original" : `Download ${name}`}
          >
            {openOriginal ? (
              <ExternalLink aria-hidden />
            ) : (
              <Download aria-hidden />
            )}
          </a>
        )}
        <DialogClose aria-label={closeLabel} title="Close">
          <X aria-hidden />
        </DialogClose>
      </div>
      <div
        ref={viewport}
        className={styles.viewport}
        data-image-viewport=""
        data-zoomed={view.scale > 1}
        role="application"
        aria-label="Image zoom and pan"
        tabIndex={-1}
        onPointerDown={start}
        onPointerMove={drag}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(event) => {
          if (event.altKey || event.metaKey || event.ctrlKey) return;
          switch (event.key) {
            case "+":
            case "=":
              move(zoomStep);
              break;
            case "-":
              move(1 / zoomStep);
              break;
            case "0":
              setView(fitImage);
              break;
            case "ArrowLeft":
              move(1, origin, { x: 60, y: 0 });
              break;
            case "ArrowRight":
              move(1, origin, { x: -60, y: 0 });
              break;
            case "ArrowUp":
              move(1, origin, { x: 0, y: 60 });
              break;
            case "ArrowDown":
              move(1, origin, { x: 0, y: -60 });
              break;
            default:
              return;
          }
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {failed ? (
          <span role="alert">Image unavailable</span>
        ) : (
          // biome-ignore lint/correctness/useImageSize lint/performance/noImgElement: Render the original file, including local blobs and animated images, at its intrinsic aspect ratio.
          <img
            ref={image}
            src={src}
            alt={alt || name}
            draggable={false}
            referrerPolicy="no-referrer"
            onLoad={measure}
            onError={() => setFailed(true)}
            style={{
              transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
            }}
          />
        )}
      </div>
    </>
  );
}

function relativePoint(
  element: HTMLElement,
  event: { clientX: number; clientY: number },
) {
  const rect = element.getBoundingClientRect();
  return {
    x: event.clientX - rect.left - rect.width / 2,
    y: event.clientY - rect.top - rect.height / 2,
  };
}
