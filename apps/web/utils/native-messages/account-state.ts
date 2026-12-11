import type { Account } from "@beeper/desktop-api/resources/accounts/accounts";

export type NativeLogin = {
  id: string;
  name: string;
  state_event?: string;
  state?: string | { state_event?: string };
  profile?: { name?: string; username?: string; phone?: string };
};

export function nativeLoginState(login: NativeLogin) {
  return (
    login.state_event ||
    (typeof login.state === "string"
      ? login.state
      : login.state?.state_event) ||
    "CONNECTING"
  );
}

export function nativeAccountStatus(login: NativeLogin): Account["status"] {
  switch (nativeLoginState(login)) {
    case "CONNECTED":
      return "connected";
    case "BACKFILLING":
      return "backfilling";
    case "CONNECTING":
    case "STARTING":
    case "RUNNING":
      return "connecting";
    case "BAD_CREDENTIALS":
    case "LOGGED_OUT":
    case "UNCONFIGURED":
      return "reconnect_required";
    case "TRANSIENT_DISCONNECT":
    case "BRIDGE_UNREACHABLE":
      return "disconnected";
    default:
      return "attention_required";
  }
}
