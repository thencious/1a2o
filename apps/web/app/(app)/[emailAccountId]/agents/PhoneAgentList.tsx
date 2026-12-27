import { Clock3, LoaderCircle, Search } from "lucide-react";
import type { CSSProperties } from "react";
import type { AgentPanel } from "@/utils/agents/types";
import { AgentAvatar, type AgentPictures } from "./AgentAvatar";
import {
  AgentOutline,
  agentStatusColors,
  agentDisplayStatus,
} from "./AgentStatus";

export function PhoneAgentList({
  rows,
  pictures,
  query,
  setQuery,
  scheduled,
  loading,
  hidden,
  online,
  onSelect,
}: {
  rows: AgentPanel[];
  pictures: AgentPictures;
  query: string;
  setQuery: (value: string) => void;
  scheduled: ReadonlySet<string | undefined>;
  loading: boolean;
  hidden: boolean;
  online: boolean;
  onSelect: (panel: AgentPanel) => void;
}) {
  const search = query.trim().toLowerCase();
  const matches = rows.filter((p) =>
    p.chat_title.toLowerCase().includes(search),
  );
  return (
    <div className="agent-index" hidden={hidden}>
      <label className="ui-search">
        <Search />
        <input
          type="search"
          aria-label="Search all agents"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search all agents"
        />
      </label>
      <div
        role="group"
        aria-label="All conversations"
        className="min-h-0 overflow-y-auto"
      >
        {matches.map((p) => {
          const avatar = pictures.get(p.chat_id || p.id, "list");
          const { prompt, response, working } = p.preview ?? {};
          const status = agentDisplayStatus(
            !online ? "Disconnected" : p.chat_id ? "Connected" : "Connecting",
            working,
            p.savedOnly,
          );
          return (
            <button
              type="button"
              key={p.chat_id || p.id}
              style={
                {
                  backgroundColor: pictures.surface(avatar),
                  "--agent-status-color": agentStatusColors[status],
                } as CSSProperties
              }
              data-status={status}
              aria-label={p.chat_title || "New agent"}
              aria-describedby={`agent-preview-${p.id}`}
              onClick={() => onSelect(p)}
            >
              <span className="relative inline-flex shrink-0">
                <AgentAvatar avatar={avatar} size={28} />
                <AgentOutline />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {p.chat_title || "New agent"}
                  </span>
                  {scheduled.has(p.id) && (
                    <Clock3
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-label="Scheduled"
                    />
                  )}
                </span>
                <span id={`agent-preview-${p.id}`} className="agent-preview">
                  <span data-preview={prompt ? "prompt" : "empty"}>
                    <span className="sr-only">{status}. Your prompt. </span>
                    <span className="truncate" dir="auto">
                      {prompt || "No prompt yet"}
                    </span>
                  </span>
                  <span data-preview={working ? "working" : "reply"}>
                    {working && (
                      <LoaderCircle
                        className="motion-safe:animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    <span className="sr-only">
                      {working ? "Status. " : "Agent reply. "}
                    </span>
                    <span className="truncate" dir="auto">
                      {response || "No reply yet"}
                    </span>
                  </span>
                </span>
              </span>
            </button>
          );
        })}
        {!matches.length && (
          <p className="p-4 text-center text-muted-foreground" role="status">
            {loading
              ? "Loading agents…"
              : search
                ? "No matching agents"
                : "No agents yet"}
          </p>
        )}
      </div>
    </div>
  );
}
