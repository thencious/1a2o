"use client";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useCallback,
  useId,
} from "react";
import { ChevronRight } from "lucide-react";
import { BeeperConnectionForm } from "./BeeperConnectionForm";
import { useRefreshMessages } from "@/hooks/useMessagingStatus";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { nativeMessagingAction } from "@/utils/actions/native-messages";
import { getActionErrorMessage } from "@/utils/error";
import type { MessagingConnectionTarget } from "@/utils/beeper/types";

async function call(p: Parameters<typeof nativeMessagingAction>[0]) {
  const result = await nativeMessagingAction(p);
  if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
  return result.data;
}
type Reply = Awaited<ReturnType<typeof call>>;
type Step = NonNullable<Reply["step"]>;
const loadQrCode = () => import("qrcode");

export function MessagingConnections({
  children,
  target,
}: {
  children?: ReactNode;
  target?: MessagingConnectionTarget;
}) {
  const refreshInbox = useRefreshMessages();
  const fieldId = useId();
  const targetNetwork =
    target?.source === "direct" ? target.networkKey : undefined;
  const [list, setList] = useState<Reply>();
  const [key, setKey] = useState("");
  const [info, setInfo] = useState<Reply>();
  const [step, setStep] = useState<Step>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [flow, setFlow] = useState("");
  const [qr, setQr] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [helper, setHelper] = useState(false);
  const [notice, setNotice] = useState("");
  const [unlink, setUnlink] = useState("");
  const version = useRef(0),
    flowRef = useRef<{ key: string; login: string } | null>(null);
  const existingAccounts = helper ? info?.accounts : undefined;
  useEffect(() => {
    let active = true;
    call({ op: "list" })
      .then((v) => {
        if (!active) return;
        setList(v);
        const network = v.catalog?.find((item) => item.key === targetNetwork);
        if (network) {
          setKey(network.key);
          if (network.reason) setFailure(network.reason);
        }
      })
      .catch((e) => {
        if (active) setFailure(e.message);
      });
    return () => {
      active = false;
      version.current++;
      const f = flowRef.current;
      if (f) call({ op: "cancel", ...f }).catch(() => {});
    };
  }, [targetNetwork]);
  const select = useCallback(
    async (choice: "native" | "desktop" | "mixed" | "linked") => {
      const { backend } = await call({ op: "select", backend: choice });
      setList((v) =>
        v?.catalog && backend
          ? { ...v, backend, direct: choice === "linked" || v.direct }
          : v,
      );
      await refreshInbox();
    },
    [refreshInbox],
  );
  const reset = useCallback(() => {
    version.current++;
    if (flowRef.current)
      call({ op: "cancel", ...flowRef.current }).catch(() => {});
    flowRef.current = null;
    setKey("");
    setUnlink("");
    setFlow("");
    setStep(undefined);
    setInfo(undefined);
    setFields({});
    setFailure("");
    setBusy(false);
    setHelper(false);
    setQr("");
  }, []);
  const accept = useCallback(
    async (s: Step, rev: number) => {
      if (rev !== version.current) return;
      flowRef.current = s.type === "complete" ? null : { key, login: s.login };
      setStep(s);
      setFields(
        Object.fromEntries(
          (s.fields ?? []).map((f) => [f.id, f.default_value ?? ""]),
        ),
      );
      if (s.type === "complete") {
        await select("linked");
        reset();
        setNotice("Account connected to Messages.");
      }
    },
    [key, select, reset],
  );
  useEffect(() => {
    if (!key || step || failure || busy) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const value = await call({ op: "check", key });
        if (stopped) return;
        if (
          helper &&
          value.accounts?.some(
            (a: { id: string; state: string }) =>
              a.state === "CONNECTED" &&
              !existingAccounts?.some(
                (old: { id: string; state: string }) =>
                  a.id === old.id && old.state === a.state,
              ),
          )
        ) {
          await select("linked");
          if (!stopped) {
            reset();
            setNotice("Account connected to Messages.");
          }
          return;
        }
        if (
          helper &&
          (value.signin === "failed" || value.signin === "closed")
        ) {
          setHelper(false);
          setFailure(
            value.signin === "failed"
              ? "Network sign-in could not complete. Try again."
              : "The sign-in window closed before an account was linked.",
          );
          return;
        }
        if (!helper) setInfo(value);
        if (value.waiting || helper) timer = setTimeout(poll, 1500);
      } catch (e) {
        if (!stopped) setFailure((e as Error).message);
      }
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [key, step, helper, failure, busy, existingAccounts, reset, select]);
  useEffect(() => {
    if (step?.type !== "display_and_wait") return;
    let stopped = false;
    const rev = version.current;
    const qrData = step.display?.type === "qr" ? step.display.data : undefined;
    if (qrData)
      loadQrCode()
        .then(({ default: QRCode }) =>
          QRCode.toDataURL(qrData, { margin: 2, width: 224 }),
        )
        .then((src) => {
          if (!stopped) setQr(src);
        })
        .catch(() => {
          if (!stopped) setFailure("Could not draw the sign-in code.");
        });
    call({
      op: "advance",
      key,
      login: step.login,
      step: step.id,
      txn: step.txn,
      type: "display_and_wait",
    })
      .then(async (r) => {
        if (!stopped && r.step) await accept(r.step, rev);
      })
      .catch((e) => {
        if (!stopped) setFailure(e.message);
      });
    return () => {
      stopped = true;
    };
  }, [key, step, accept]);
  async function action(fn: () => Promise<void>) {
    setFailure("");
    setBusy(true);
    const rev = version.current;
    try {
      await fn();
    } catch (e) {
      if (rev === version.current) setFailure((e as Error).message);
    } finally {
      if (rev === version.current) setBusy(false);
    }
  }
  const selected = list?.catalog?.find((n) => n.key === key);
  const needsHelper =
    step && !["user_input", "display_and_wait", "complete"].includes(step.type);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-sm text-muted-foreground">
        Use either connection method, or use both in one inbox.
      </p>
      <div className="divide-y rounded-md border">
        <ConnectionOption
          title="Connect apps directly"
          description="Sign in to each app or scan its QR code to link it to 1a2o."
          initiallyOpen={target?.source === "direct"}
        >
          <label className="flex flex-wrap items-center gap-2">
            Messaging app
            <select
              aria-label="Choose messaging network"
              disabled={!list?.catalog}
              className="h-9 rounded-md border bg-background px-2"
              value={key}
              onChange={(e) => {
                const k = e.target.value;
                reset();
                setNotice("");
                if (!k) return;
                setKey(k);
                const reason = list?.catalog?.find((n) => n.key === k)?.reason;
                if (reason) {
                  setFailure(reason);
                  return;
                }
                action(async () => {
                  await call({ op: "prepare", key: k });
                });
              }}
            >
              <option value="">
                {list?.catalog
                  ? "Choose network"
                  : failure
                    ? "Apps unavailable"
                    : "Loading apps…"}
              </option>
              {list?.catalog?.map((n) => (
                <option key={n.key} value={n.key}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
          {key && (
            <div className="space-y-2 rounded-md border p-3">
              {!failure && !step && !helper && (!info || info.waiting) && (
                <p role="status">
                  {info?.detail ?? `Preparing ${selected?.name}…`}
                </p>
              )}
              {info?.needsTelegramApp && (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    action(async () => {
                      await call({
                        op: "telegramApp",
                        apiId: Number(fields.apiId),
                        apiHash: fields.apiHash,
                      });
                      setFields({});
                      setInfo(undefined);
                    });
                  }}
                >
                  <a
                    href="https://my.telegram.org/apps"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    Get your Telegram app ID and hash
                  </a>
                  <Input
                    aria-label="Telegram app ID"
                    placeholder="App ID"
                    type="number"
                    required
                    value={fields.apiId ?? ""}
                    onChange={(e) =>
                      setFields({ ...fields, apiId: e.target.value })
                    }
                  />
                  <Input
                    aria-label="Telegram app hash"
                    placeholder="App hash"
                    type="password"
                    pattern="[A-Fa-f0-9]{32}"
                    required
                    value={fields.apiHash ?? ""}
                    onChange={(e) =>
                      setFields({ ...fields, apiHash: e.target.value })
                    }
                  />
                  <Button size="sm" disabled={busy}>
                    Continue
                  </Button>
                </form>
              )}
              {(info?.accounts ?? []).map(
                (account: { id: string; name: string; state: string }) => (
                  <p key={account.id}>
                    {account.name} ·{" "}
                    {account.state.toLowerCase().replaceAll("_", " ")}{" "}
                    {unlink === account.id ? (
                      <>
                        <button
                          type="button"
                          className="text-xs underline"
                          onClick={() =>
                            action(async () => {
                              await call({
                                op: "unlink",
                                key,
                                login: account.id,
                              });
                              setUnlink("");
                              setInfo(await call({ op: "check", key }));
                              await refreshInbox();
                            })
                          }
                        >
                          Confirm disconnect
                        </button>{" "}
                        <button
                          type="button"
                          className="text-xs"
                          onClick={() => setUnlink("")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="text-xs underline"
                        onClick={() => setUnlink(account.id)}
                      >
                        Disconnect
                      </button>
                    )}
                  </p>
                ),
              )}
              {!step &&
                !helper &&
                info?.flows?.map((f) => (
                  <Button
                    key={f.id}
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      action(async () => {
                        const rev = version.current;
                        setFlow(f.id);
                        const result = await call({
                          op: "start",
                          key,
                          flow: f.id,
                        });
                        if (result.step) await accept(result.step, rev);
                      })
                    }
                  >
                    {f.name}
                  </Button>
                ))}
              {info?.flows && !helper && !step && flow && failure && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    action(async () => {
                      await call({ op: "helper", key, flow });
                      setHelper(true);
                    })
                  }
                >
                  Open network sign-in
                </Button>
              )}
              {step && !needsHelper && <p>{step.instructions}</p>}
              {step?.display?.type === "qr" && qr && (
                <Image
                  unoptimized
                  width={224}
                  height={224}
                  className="size-48 rounded"
                  alt={`Scan to connect ${selected?.name}`}
                  src={qr}
                />
              )}
              {step?.display && step.display.type !== "qr" && (
                <p className="text-lg">{step.display.data}</p>
              )}
              {step?.type === "user_input" && (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    action(async () => {
                      const rev = version.current;
                      const r = await call({
                        op: "advance",
                        key,
                        login: step.login,
                        step: step.id,
                        txn: step.txn,
                        type: "user_input",
                        fields,
                      });
                      if (r.step) await accept(r.step, rev);
                    });
                  }}
                >
                  {step.fields?.map((f) => (
                    <label
                      key={f.id}
                      htmlFor={fieldId + f.id}
                      className="block"
                    >
                      {f.name}
                      {f.type === "select" ? (
                        <select
                          id={fieldId + f.id}
                          value={fields[f.id] ?? ""}
                          required={!f.optional}
                          onChange={(e) =>
                            setFields({ ...fields, [f.id]: e.target.value })
                          }
                        >
                          <option value="">Choose</option>
                          {f.options?.map((o) =>
                            typeof o === "string" ? (
                              <option key={o}>{o}</option>
                            ) : (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ),
                          )}
                        </select>
                      ) : (
                        <Input
                          id={fieldId + f.id}
                          type={
                            f.type === "password" || f.type === "token"
                              ? "password"
                              : f.type === "email"
                                ? "email"
                                : "text"
                          }
                          required={!f.optional}
                          value={fields[f.id] ?? ""}
                          onChange={(e) =>
                            setFields({ ...fields, [f.id]: e.target.value })
                          }
                        />
                      )}
                    </label>
                  ))}
                  <Button size="sm" disabled={busy}>
                    Continue
                  </Button>
                </form>
              )}
              {needsHelper && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    action(async () => {
                      await call({
                        op: "cancel",
                        key,
                        login: step.login,
                      }).catch(() => {});
                      flowRef.current = null;
                      await call({ op: "helper", key, flow });
                      setStep(undefined);
                      setHelper(true);
                    })
                  }
                >
                  Sign in to {selected?.name}
                </Button>
              )}
              {helper && (
                <p role="status">
                  Complete the provider sign-in on the computer running 1a2o.
                </p>
              )}
              <button
                type="button"
                className="block text-xs text-muted-foreground underline"
                onClick={reset}
              >
                Close
              </button>
            </div>
          )}
        </ConnectionOption>
        <ConnectionOption
          title="Connect with Beeper"
          description="Manage your accounts in Beeper Desktop and bring their conversations into 1a2o."
          initiallyOpen={target?.source === "beeper"}
        >
          <BeeperConnectionForm
            linked={Boolean(list?.legacy)}
            onConnected={() => {
              call({ op: "list" })
                .then(setList)
                .catch((error) => setFailure(error.message));
              refreshInbox().catch((error) => setFailure(error.message));
            }}
          />
          {list?.legacy && children}
        </ConnectionOption>
      </div>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {list?.legacy && list.direct && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Show conversations from
          <select
            className="rounded border bg-background px-2 py-1"
            value={list.backend}
            disabled={busy}
            onChange={(e) => {
              const value = e.target.value as "native" | "desktop" | "mixed";
              action(() => select(value));
            }}
          >
            <option value="mixed">All connections</option>
            <option value="native">Direct connections only</option>
            <option value="desktop">Beeper only</option>
          </select>
        </label>
      )}
    </div>
  );
}

function ConnectionOption({
  title,
  description,
  children,
  initiallyOpen,
}: {
  title: string;
  description: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  return (
    <details className="group" open={initiallyOpen || undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-md px-3 py-2.5 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="block text-sm text-muted-foreground">
            {description}
          </span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground group-open:rotate-90"
        />
      </summary>
      <div className="space-y-3 px-3 pb-3 pt-1">{children}</div>
    </details>
  );
}
