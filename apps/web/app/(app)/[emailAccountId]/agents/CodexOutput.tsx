"use client";

import { createContext, useContext, useState } from "react";
import { code } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";
import {
  CodeBlock,
  Streamdown,
  defaultRemarkPlugins,
  type CustomRendererProps,
} from "streamdown";
import "katex/dist/katex.min.css";
import { CodexArtifact } from "./CodexArtifact";
import { CodexMedia } from "./CodexMedia";
import { fileName, localFile, mediaKind } from "./artifact-files";

export type CodexPart = {
  type: string;
  text?: string;
  url?: string;
  path?: string;
  name?: string;
  data?: string;
  mimeType?: string;
};
export type CodexItem = {
  id: string;
  type: string;
  text?: string;
  content?: CodexPart[];
  command?: string;
  progress?: string;
  source?: string;
  processId?: string | null;
  startedAtMs?: number | null;
  waitingForTerminal?: boolean;
  arguments?: unknown;
  action?: {
    url?: string;
    queries?: string[];
    query?: string;
    pattern?: string;
  };
  status?: string;
  phase?: string;
  streaming?: boolean;
  aggregatedOutput?: string;
  exitCode?: number;
  changes?: { path: string; diff: string }[];
  summary?: string[];
  path?: string;
  memoryCitation?: {
    entries: {
      path: string;
      lineStart: number;
      lineEnd: number;
      note: string;
    }[];
  };
  tool?: string;
  server?: string;
  result?: string | { content?: CodexPart[] };
  error?: { message?: string };
  savedPath?: string;
  query?: string;
  review?: string;
  revisedPrompt?: string;
  failure?: { message?: string };
};

function Artifact({
  code: original,
  language,
  isIncomplete,
}: CustomRendererProps) {
  const [view, setView] = useState<"preview" | "source" | "edit" | null>(null);
  const [edited, setEdited] = useState<string | null>(null);
  const source = edited ?? original;
  const svg = language === "svg";
  const preview =
    !isIncomplete && (view === "preview" || (view === null && svg));
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
  const uri = `data:${svg ? "image/svg+xml" : "text/html"};charset=utf-8,${encodeURIComponent(source)}`;
  return (
    <figure className="my-2 min-w-0 overflow-hidden rounded-md border">
      <div className="flex items-center gap-2 bg-muted px-2 py-1 text-xs">
        <span className="mr-auto uppercase">{language}</span>
        <button
          type="button"
          disabled={isIncomplete}
          aria-pressed={preview}
          onClick={() => setView("preview")}
        >
          {svg ? "Preview" : "Run preview"}
        </button>
        <button
          type="button"
          aria-pressed={!preview}
          onClick={() => setView("source")}
        >
          Source
        </button>
        <button
          type="button"
          disabled={isIncomplete}
          aria-pressed={view === "edit"}
          onClick={() => setView("edit")}
        >
          Edit
        </button>
        {edited !== null && (
          <button type="button" onClick={() => setEdited(null)}>
            Reset
          </button>
        )}
        <a href={uri} download={`artifact.${svg ? "svg" : "html"}`}>
          Save
        </a>
      </div>
      {view === "edit" ? (
        <textarea
          aria-label="Artifact source"
          spellCheck={false}
          className="block min-h-32 w-full resize-y bg-background p-2 font-mono"
          value={source}
          onChange={(e) => setEdited(e.target.value)}
        />
      ) : preview ? (
        svg ? (
          <span className="flex justify-center">
            <CodexMedia
              kind="image"
              src={uri}
              name="artwork.svg"
              alt="Vector artwork"
            />
          </span>
        ) : (
          <iframe
            title="Interactive HTML preview"
            className="h-72 w-full resize-y bg-white"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">${source}`}
          />
        )
      ) : (
        <CodeBlock code={source} language={language} />
      )}
    </figure>
  );
}
const plugins = {
  code,
  math: createMathPlugin({ singleDollarTextMath: true }),
  mermaid,
  renderers: [{ language: ["svg", "html", "htm"], component: Artifact }],
};

const artifactPrefix = "/__codex_conversation_file__/";
type MarkdownNode = { type: string; url?: string; children?: MarkdownNode[] };
function localFileLinks() {
  function visit(node: MarkdownNode) {
    if (
      ["link", "image", "definition"].includes(node.type) &&
      node.url &&
      localFile(node.url)
    ) {
      node.url = artifactPrefix + encodeURIComponent(node.url);
    }
    node.children?.forEach(visit);
  }
  return visit;
}
const remarkPlugins = [...Object.values(defaultRemarkPlugins), localFileLinks];
function artifactPath(url: string) {
  return decodeURIComponent(url.slice(artifactPrefix.length));
}
const CompleteMessage = createContext(true);
function MarkdownImage({ src, alt }: React.ComponentProps<"img">) {
  const complete = useContext(CompleteMessage);
  if (typeof src !== "string" || !src) return null;
  if (src.startsWith(artifactPrefix)) {
    const path = artifactPath(src);
    return (
      <CodexArtifact
        key={path}
        path={path}
        label={alt}
        inlineMedia={complete}
      />
    );
  }
  const name = /^https?:/i.test(src)
    ? fileName(src.split(/[?#]/, 1)[0])
    : "Image";
  return (
    <CodexMedia
      key={src}
      kind="image"
      src={src}
      name={name}
      alt={alt ? fileName(alt) : undefined}
    />
  );
}
function MarkdownLink({ href, children }: React.ComponentProps<"a">) {
  const complete = useContext(CompleteMessage);
  if (href?.startsWith(artifactPrefix)) {
    const path = artifactPath(href);
    return (
      <CodexArtifact
        key={path}
        path={path}
        label={children}
        inlineMedia={complete && !!mediaKind(path)}
      />
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
const mediaComponents: import("streamdown").Components = {
  a: MarkdownLink,
  img: MarkdownImage,
};
function Markdown({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <CompleteMessage.Provider value={!streaming}>
      <Streamdown
        mode={streaming ? "streaming" : "static"}
        isAnimating={!!streaming}
        plugins={plugins}
        components={mediaComponents}
        remarkPlugins={remarkPlugins}
        mermaid={{ config: { securityLevel: "strict", theme: "dark" } }}
      >
        {text}
      </Streamdown>
    </CompleteMessage.Provider>
  );
}

function Part({ part }: { part: CodexPart }) {
  const kind = part.type.replace(/^local(?=[A-Z])/, "").toLowerCase();
  if (kind === "image" || kind === "audio" || kind === "video") {
    const url =
      part.url ??
      (part.data && part.mimeType
        ? `data:${part.mimeType};base64,${part.data}`
        : undefined);
    if (
      url &&
      (/^https?:\/\//i.test(url) ||
        url.toLowerCase().startsWith(`data:${kind}/`))
    ) {
      return (
        <CodexMedia
          kind={kind}
          src={url}
          path={part.path}
          name={part.name || part.path || `Attached ${kind}`}
        />
      );
    }
    const path = part.path || (url && localFile(url) ? url : undefined);
    if (path) return <CodexArtifact key={path} path={path} inlineMedia />;
  }
  const attachment = part.text?.match(/^Attached file: ([^\r\n]+)$/)?.[1];
  const path = part.path || attachment;
  if (path && localFile(path) && mediaKind(path))
    return <CodexArtifact key={path} path={path} inlineMedia />;
  return (
    <span className="whitespace-pre-wrap break-words">
      {part.text ??
        part.path ??
        part.name ??
        (kind === "image" ? "Image attachment" : "")}
    </span>
  );
}

const toolLabels: Record<string, string> = {
  commandExecution: "Command",
  webSearch: "Web lookup",
  fileChange: "File changes",
  mcpToolCall: "Tool call",
  dynamicToolCall: "Tool call",
  collabAgentToolCall: "Agent task",
};

function activityState(item: CodexItem, running: boolean) {
  if (
    item.error ||
    (item.exitCode != null && item.exitCode !== 0) ||
    ["failed", "declined", "interrupted"].includes(item.status ?? "")
  )
    return "failed";
  if (running && (item.streaming || item.status === "inProgress"))
    return "running";
  return "finished";
}

export function CodexTurnOutput({
  items,
  running,
  actionGroup,
}: {
  items: CodexItem[];
  running: boolean;
  actionGroup: string;
}) {
  const rows: React.ReactNode[] = [];
  // Use start order so a late completion cannot reopen an older action.
  const latestAction = running
    ? items.findLast(
        (item) =>
          toolLabels[item.type] ||
          (item.type === "reasoning" && item.summary?.length),
      )
    : undefined;
  let group: CodexItem[] = [];
  function flush() {
    if (!group.length) return;
    const finished = group;
    group = [];
    const counts = new Map<string, number>();
    for (const item of finished) {
      const label =
        item.type === "fileChange"
          ? "file update"
          : toolLabels[item.type].toLowerCase();
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const summary = Array.from(
      counts,
      ([name, count]) => `${count} ${name}${count === 1 ? "" : "s"}`,
    ).join(", ");
    rows.push(
      <details
        name={actionGroup}
        key={`finished-${finished[0].id}`}
        className="my-1 min-w-0 text-xs text-muted-foreground"
      >
        <summary className="cursor-pointer">Completed {summary}</summary>
        <div className="border-l pl-2">
          {finished.map((item) => (
            <CodexOutput key={item.id} item={item} />
          ))}
        </div>
      </details>,
    );
  }
  for (const item of items) {
    if (item.type === "reasoning" && !item.summary?.length) continue;
    if (
      item !== latestAction &&
      toolLabels[item.type] &&
      activityState(item, running) === "finished"
    )
      group.push(item);
    else {
      flush();
      rows.push(
        <CodexOutput
          key={item.id}
          item={item}
          running={running}
          actionGroup={actionGroup}
          keepOpen={item === latestAction}
        />,
      );
    }
  }
  flush();
  return <>{rows}</>;
}

function CodexOutput({
  item,
  running = false,
  actionGroup,
  keepOpen = false,
}: {
  item: CodexItem;
  running?: boolean;
  actionGroup?: string;
  keepOpen?: boolean;
}) {
  if (item.type === "userMessage")
    return (
      <div className="mb-2 ml-auto grid w-fit max-w-[90%] gap-1 rounded-lg bg-muted px-2.5 py-1.5">
        {item.content?.map((part, i) => (
          <Part key={i} part={part} />
        ))}
      </div>
    );
  if (item.type === "agentMessage" || item.type === "plan" || item.review)
    return (
      <div className="mb-2 min-w-0 break-words leading-relaxed">
        <Markdown
          text={item.text ?? item.review ?? ""}
          streaming={item.streaming}
        />
        {!!item.memoryCitation?.entries.length && (
          <details>
            <summary>Sources</summary>
            {item.memoryCitation.entries.map((ref, i) => (
              <p key={i}>
                {ref.path} ? {ref.lineStart}-{ref.lineEnd} {ref.note}
              </p>
            ))}
          </details>
        )}
      </div>
    );
  if (item.type === "imageView" && item.path)
    return (
      <CodexArtifact
        key={item.path}
        path={item.path}
        inlineMedia={!item.streaming}
      />
    );
  if (item.type === "imageGeneration") {
    if (typeof item.result === "string" && item.result)
      return (
        <CodexMedia
          kind="image"
          name={item.savedPath || "Generated image.png"}
          path={item.savedPath}
          src={`data:image/png;base64,${item.result}`}
        />
      );
    if (item.savedPath)
      return (
        <CodexArtifact
          key={item.savedPath}
          path={item.savedPath}
          inlineMedia={!item.streaming}
        />
      );
    return (
      <span>{item.failure?.message || item.status || "Image generation"}</span>
    );
  }
  if (item.type === "reasoning" && !item.summary?.length) return null;
  const state = activityState(item, running);
  const command = item.command?.replace(
    /^\s*(?:"[^"]*[\\/](?:powershell|pwsh)\.exe"|(?:\S*[\\/])?(?:powershell|pwsh)(?:\.exe)?)\s+-Command\s+(["'])([\s\S]*)\1$/i,
    "$2",
  );
  const target =
    item.action?.url ||
    item.query ||
    item.action?.queries?.join(", ") ||
    item.action?.query;
  const label =
    (command ||
      item.tool ||
      target ||
      toolLabels[item.type] ||
      {
        fileChange: "File changes",
        reasoning: "Summary",
        webSearch: "Web search",
      }[item.type]) ??
    item.type.replace(/([a-z])([A-Z])/g, "$1 $2");
  const parts =
    typeof item.result === "object" ? item.result?.content : undefined;
  return (
    <details
      key={state}
      name={actionGroup}
      open={keepOpen && state !== "failed"}
      className="my-1 min-w-0 rounded text-xs text-muted-foreground"
    >
      <summary className="cursor-pointer truncate" title={label}>
        {state === "running" && "Running · "}
        {state === "failed" &&
          `${item.status && item.status !== "completed" ? item.status : "Failed"} · `}
        {state === "running" && toolLabels[item.type]
          ? item.tool || toolLabels[item.type]
          : label}
      </summary>
      {item.command && (
        <pre className="whitespace-pre-wrap break-all">
          {state === "running" ? command : item.command}
        </pre>
      )}
      {target && <p className="break-all">{target}</p>}
      {item.arguments != null && (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all">
          {JSON.stringify(item.arguments, null, 2)}
        </pre>
      )}
      {item.progress && <p className="break-words">{item.progress}</p>}
      {item.aggregatedOutput && (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
          {item.aggregatedOutput}
        </pre>
      )}
      {item.exitCode != null && <p>Exit code {item.exitCode}</p>}
      {item.changes?.map((change, i) => (
        <div key={i}>
          <p className="break-all">{change.path}</p>
          <CodeBlock code={change.diff} language="diff" />
        </div>
      ))}
      {item.summary?.map((line, i) => (
        <Markdown key={i} text={line} />
      ))}
      {parts?.map((part, i) => (
        <Part key={i} part={part} />
      ))}
      {item.error?.message && <p>{item.error.message}</p>}
    </details>
  );
}
