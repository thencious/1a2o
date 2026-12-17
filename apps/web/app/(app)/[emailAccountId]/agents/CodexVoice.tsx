"use client";
import { useEffect, useRef, useState } from "react";
import { AudioLines, MicOff, Mic, Square } from "lucide-react";

type VoiceSession = {
  peer?: RTCPeerConnection;
  stream?: MediaStream;
  audio?: HTMLAudioElement;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setTimeout>;
  started?: boolean;
};
type Props = {
  events: EventTarget;
  enabled: boolean;
  rpc: <T>(type: string, payload?: object) => Promise<T>;
  onError: (message: string) => void;
  onAdd: (file: File) => void;
  record?: boolean;
};
export function CodexVoice({
  events,
  enabled,
  rpc,
  onError,
  onAdd,
  record = false,
}: Props) {
  const session = useRef<VoiceSession | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "live">("idle");
  const [muted, setMuted] = useState(false);
  function release() {
    const current = session.current;
    session.current = null;
    if (current) {
      clearTimeout(current.timer);
      if (current.recorder?.state === "recording") current.recorder.stop();
      current.stream?.getTracks().forEach((t) => t.stop());
      current.peer?.close();
      if (current.audio) {
        current.audio.pause();
        current.audio.srcObject = null;
      }
    }
    setState("idle");
    setMuted(false);
    return current;
  }
  function stop() {
    if (release()?.started) void rpc("voiceStop").catch(() => {});
  }
  useEffect(() => {
    if (!enabled) {
      stop();
      return;
    }
    const listener = (event: Event) => {
      const { method, params } = (event as CustomEvent).detail;
      const current = session.current;
      if (!current?.peer) return;
      if (method === "thread/realtime/sdp") {
        current.peer
          .setRemoteDescription({ type: "answer", sdp: params.sdp })
          .catch((e) => {
            stop();
            onError(e.message);
          });
      } else if (
        method === "thread/realtime/error" ||
        method === "thread/realtime/closed"
      ) {
        release();
        if (params.message) onError(params.message);
      }
    };
    events.addEventListener("voice", listener);
    return () => {
      events.removeEventListener("voice", listener);
      stop();
    };
  }, [enabled, events, rpc, onError]);
  async function start() {
    if (session.current || !enabled) return;
    const current: VoiceSession = {};
    session.current = current;
    setState("connecting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      current.stream = stream;
      if (record) {
        const recorder = new MediaRecorder(stream);
        current.recorder = recorder;
        const buffers: BlobPart[] = [];
        let bytes = 0;
        recorder.ondataavailable = (e) => {
          if (e.data.size) {
            bytes += e.data.size;
            buffers.push(e.data);
            if (bytes >= 7.5 * 1024 * 1024 && recorder.state === "recording")
              stop();
          }
        };
        recorder.onstop = () => {
          const mime = recorder.mimeType.split(";")[0];
          if (bytes)
            onAdd(
              new File(
                buffers,
                "recording." + (mime.includes("mp4") ? "m4a" : "webm"),
                { type: mime },
              ),
            );
        };
        recorder.start(1000);
        setState("live");
        return;
      }
      const peer = new RTCPeerConnection();
      current.peer = peer;
      const audio = new Audio();
      current.audio = audio;
      peer.ontrack = (e) => {
        audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void audio.play().catch((err) => onError(err.message));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") {
          clearTimeout(current.timer);
          setState("live");
        } else if (peer.connectionState === "failed") {
          stop();
          onError("Voice connection failed.");
        }
      };
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.createDataChannel("oai-events");
      await peer.setLocalDescription(await peer.createOffer());
      if (session.current !== current) return;
      current.started = true;
      current.timer = setTimeout(() => {
        if (session.current === current) {
          stop();
          onError("Codex did not connect the voice session.");
        }
      }, 30000);
      await rpc("voiceStart", { sdp: peer.localDescription?.sdp });
    } catch (error) {
      if (session.current === current) {
        stop();
        onError((error as Error).message);
      }
    }
  }
  const title = record
    ? state === "idle"
      ? "Record audio attachment"
      : "Finish recording"
    : state === "idle"
      ? "Start Codex voice"
      : "End Codex voice";
  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        disabled={!enabled}
        aria-label={title}
        title={title}
        className="inline-flex h-7 items-center gap-1 rounded px-1.5 hover:bg-muted"
        onClick={() => (state === "idle" ? void start() : stop())}
      >
        {state === "idle" ? <AudioLines size={15} /> : <Square size={12} />}{" "}
        {record
          ? state === "idle"
            ? "Record audio"
            : "Finish recording"
          : state === "connecting"
            ? "Connecting…"
            : null}
      </button>
      {state === "live" && !record && (
        <button
          type="button"
          aria-label={muted ? "Unmute" : "Mute"}
          className="p-1"
          onClick={() => {
            session.current?.stream
              ?.getAudioTracks()
              .forEach((t) => (t.enabled = muted));
            setMuted(!muted);
          }}
        >
          {muted ? <MicOff size={13} /> : <Mic size={13} />}
        </button>
      )}
    </span>
  );
}
