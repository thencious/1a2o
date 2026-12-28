import "./app.css";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import {
  Ellipsis,
  Link2Off,
  RefreshCw,
  ArrowLeft,
  LoaderCircle,
  X,
} from "lucide-react";
import { mutate } from "swr";
import { AgentsWorkspace } from "../app/(app)/[emailAccountId]/agents/AgentsWorkspace";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { pairPhone } from "../utils/agents/phone/client.mjs";
import { openInvite } from "../utils/agents/phone/protocol.mjs";
import { remoteAgents, installClient } from "./backend.mjs";
import { phoneDrafts } from "./drafts.mjs";
import { PhoneTabs, phoneTabs } from "@/components/workspace/PhoneTabs";
import { PhoneUpdate } from "@/components/workspace/PhoneUpdate";

const reasons = {
  pairing: "Pairing with your PC…",
  connecting: "Connecting to your PC…",
  revoked: "This phone was disconnected on the PC.",
  invalid: "Couldn’t pair. Use a new code from Settings → Agents on the PC.",
  upgrade:
    "Enable full controls for this phone in Settings → Agents on your PC, then reconnect.",
  offline: "Can’t reach your PC. Check that it’s awake and online.",
  unavailable: "The Agents service on your PC is reconnecting.",
};

function App({ initial, channel }) {
  const tabIds = initial.tabs?.split(",");
  const [status, setStatus] = useState(
    initial.revoked ? "revoked" : initial.invite ? "pairing" : "connecting",
  );
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState("");
  const [offer, setOffer] = useState("");
  const [applying, setApplying] = useState(false);
  const [host] = useState(() => {
    const post = (data) => channel.postMessage(JSON.stringify(data));
    const storage = phoneDrafts(initial.drafts, post);
    let checking = false;
    async function checkPanel() {
      if (!initial.panel || checking || document.hidden) return;
      checking = true;
      try {
        const next = await client.panelVersion(initial.panel);
        setOffer(next?.id || "");
      } catch {
        // Keep the installed editor when the PC is unavailable.
      } finally {
        checking = false;
      }
    }
    function updateFailed() {
      setApplying(false);
      setError("Couldn’t update Agents. Tap Update available to retry.");
    }
    async function applyPanel() {
      setError("");
      setApplying(true);
      try {
        const release = await client.panelUpdate(initial.panel);
        if (!release) {
          setOffer("");
          setApplying(false);
          return;
        }
        post({ type: "panelUpdate", release, apply: true });
      } catch {
        updateFailed();
      }
    }
    const client = remoteAgents({
      notify(next, value) {
        setStatus(next);
        if (value) setGeneration(value);
        if (next === "connected" && value && value !== lastChecked) {
          lastChecked = value;
          setTimeout(checkPanel, 500);
        }
        if (next === "revoked") post({ type: "revoked" });
      },
      update(key, value) {
        if (value) mutate(key, value, false);
        else mutate(key);
      },
    });
    installClient(client);
    let device = initial.device;
    let lastChecked = 0;
    let saving;
    const connect = () => {
      if (device && !document.hidden) client.start(device);
    };
    function back() {
      const popup = document.querySelector(
        '[role="dialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]',
      );
      if (
        popup ||
        document.activeElement?.matches("[data-agent-title-editor]")
      ) {
        (document.activeElement || document).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        return;
      }
      if (!document.querySelector("[data-phone-agents]")) {
        post({ type: "close" });
        return;
      }
      window.dispatchEvent(new Event("agents:back"));
    }
    channel.onmessage = ({ data }) => {
      if (data === "back") back();
      if (data === "updateFailed") updateFailed();
      if (data === "updateStaged") {
        setOffer("");
        setApplying(false);
        setError("Update ready. Reopen Agents to finish.");
      }
      if (data === "saved") saving?.resolve();
      if (data === "storageError") {
        saving?.reject();
        setError("Couldn’t save changes on this phone.");
      }
      if (data[0] === "{") {
        const m = JSON.parse(data);
        if (m.type === "document") storage.received(m);
        if (m.type === "speech")
          window.dispatchEvent(
            new CustomEvent("agents:speech", { detail: m.text }),
          );
      }
    };
    return {
      storage,
      checkPanel,
      applyPanel,
      resume: client.resume,
      connect,
      post,
      exit: () => post({ type: "close" }),
      async start() {
        if (initial.revoked) return;
        if (initial.invite) {
          try {
            device = await pairPhone(
              openInvite(initial.invite),
              initial.name || "Android phone",
              (next) =>
                new Promise((resolve, reject) => {
                  saving = { resolve, reject };
                  post({ type: "device", device: next });
                }),
            );
          } catch {
            setStatus("invalid");
            return;
          } finally {
            saving = null;
          }
        }
        connect();
      },
      stop: () => client.close(),
      revoke: () => {
        device = undefined;
        client.close();
      },
    };
  });
  useEffect(() => {
    host.post({ type: "panelReady" });
    host.start();
    const resume = () => (document.hidden ? host.stop() : host.connect());
    const failure = (e) => setError(e.detail);
    const dictate = () => host.post({ type: "dictate" });
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("agents:error", failure);
    window.addEventListener("agents:dictate", dictate);
    window.addEventListener("online", host.connect);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("agents:error", failure);
      window.removeEventListener("agents:dictate", dictate);
      window.removeEventListener("online", host.connect);
      host.stop();
    };
  }, [host]);
  useEffect(() => {
    if (status === "revoked") host.revoke();
  }, [status, host]);
  useEffect(() => {
    if (!initial.panel || status !== "connected" || applying) return;
    const poll = setInterval(host.checkPanel, 60_000);
    return () => clearInterval(poll);
  }, [initial.panel, status, applying, host]);
  const options = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Connection options">
          <Ellipsis className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={host.connect}>
          <RefreshCw className="mr-2 size-4" />
          Reconnect
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => host.post({ type: "forget" })}>
          <Link2Off className="mr-2 size-4" />
          Forget PC
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const ready =
    generation > 0 && !["upgrade", "invalid", "revoked"].includes(status);
  const busy = ["connecting", "pairing"].includes(status);
  return (
    <>
      {error && (
        <div className="phone-alert" role="alert">
          <span>{error}</span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setError("")}
            aria-label="Dismiss"
          >
            <X className="size-4" />
          </Button>
        </div>
      )}
      {status !== "connected" && (
        <div className={ready ? "phone-alert" : "phone-start"} role="status">
          {!ready && (
            <Button
              className="absolute left-2 top-2"
              aria-label="Close Agents"
              onClick={host.exit}
              variant="ghost"
              size="icon"
            >
              <ArrowLeft className="size-5" />
            </Button>
          )}
          {busy && <LoaderCircle className="size-5 animate-spin" />}
          <span>{reasons[status]}</span>
          {!busy &&
            (status === "invalid" || status === "revoked" ? (
              <Button
                variant="secondary"
                onClick={() =>
                  host.post({ type: status === "invalid" ? "setup" : "forget" })
                }
              >
                Pair again
              </Button>
            ) : (
              <Button variant="secondary" onClick={host.connect}>
                Retry
              </Button>
            ))}
          {!ready &&
            !busy &&
            !["invalid", "revoked"].includes(status) &&
            options}
        </div>
      )}
      {ready && (
        <AgentsWorkspace
          phone={{
            options,
            exit: host.exit,
            generation,
            online: status === "connected",
            storage: host.storage,
            resume: host.resume,
          }}
        />
      )}
      {offer && status === "connected" && (
        <PhoneUpdate id={offer} busy={applying} onApply={host.applyPanel} />
      )}
      {tabIds?.length > 0 && (
        <PhoneTabs
          active="agents"
          tabs={phoneTabs(tabIds, {
            pinContacts: tabIds.includes("contacts"),
          })}
          onSelect={(tab) => {
            if (tab !== "agents") host.post({ type: "workspaceTab", tab });
          }}
        />
      )}
    </>
  );
}
function attach(event) {
  if (!event.ports?.length) return;
  window.removeEventListener("message", attach);
  createRoot(document.getElementById("root")).render(
    <App initial={JSON.parse(event.data)} channel={event.ports[0]} />,
  );
}
window.addEventListener("message", attach);
