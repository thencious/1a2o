"use client";

import { createContext, memo, useContext, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTheme } from "next-themes";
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
import {
  useHistoryDetail,
  type SavedImage,
  type SavedItem,
} from "./conversation-history";
import { CodexArtifact } from "./CodexArtifact";
import promptStyles from "./agent-prompt.module.css";
import { CodexMedia } from "./CodexMedia";
import { fileName, localFile, mediaKind } from "./artifact-files";
import {
  actionExcerpt,
  activityState,
  attachmentPath,
  toolContent,
  promptSections,
  turnOutputRows,
} from "./codex-output-content";

export type CodexPart = {
  imageRef?: SavedImage;
  type: string;
  text?: string;
  url?: string;
  imageUrl?: string;
  image_url?: string;
  audioUrl?: string;
  audio_url?: string;
  path?: string;
  name?: string;
  data?: string;
  mimeType?: string;
};
export type CodexItem = {
  imageRef?: SavedImage;
  outputRef?: SavedItem;
  id: string;
  type: string;
  text?: string;
  content?: CodexPart[];
  contentItems?: CodexPart[];
  output?: string | CodexPart[];
  name?: string;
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
  const { resolvedTheme } = useTheme();
  return (
    <CompleteMessage.Provider value={!streaming}>
      <Streamdown
        mode={streaming ? "streaming" : "static"}
        isAnimating={!!streaming}
        plugins={plugins}
        components={mediaComponents}
        remarkPlugins={remarkPlugins}
        mermaid={{
          config: {
            securityLevel: "strict",
            theme: resolvedTheme === "light" ? "default" : "dark",
          },
        }}
      >
        {text}
      </Streamdown>
    </CompleteMessage.Provider>
  );
}

function SavedImagePreview({
  image,
  path,
}: {
  image: SavedImage;
  path?: string;
}) {
  const { ref, value, failed, retry } = useHistoryDetail<{
    url?: string;
    result?: string;
  }>("savedImage", image);
  const src =
    value?.url || (value?.result && `data:image/png;base64,${value.result}`);
  if (src?.startsWith("data:image/"))
    return (
      <CodexMedia
        kind="image"
        src={src}
        name={path || "Attached image"}
        path={path}
      />
    );
  return (
    <span ref={ref} className="inline-block text-xs text-muted-foreground">
      {failed || value ? (
        <button type="button" onClick={retry}>
          Retry image
        </button>
      ) : (
        "Loading image…"
      )}
    </span>
  );
}

function Part({ part }: { part: CodexPart }) {
  if (part.imageRef) return <SavedImagePreview image={part.imageRef} />;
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
  const path = attachmentPath(part);
  if (path && localFile(path) && mediaKind(path))
    return <CodexArtifact key={path} path={path} inlineMedia />;
  return (
    <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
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
  functionCallOutput: "Tool result",
  collabAgentToolCall: "Agent task",
  imageGeneration: "Image generation",
};

export type LiveAction = {
  itemId: string;
  label: string;
  detail?: string;
  controls: React.ReactNode;
};

export const CodexTurnOutput = memo(function CodexTurnOutput({
  items,
  running,
  actionGroup,
  live,
}: {
  items: CodexItem[];
  running: boolean;
  actionGroup: string;
  live?: LiveAction;
}) {
  return promptSections(turnOutputRows(items, running)).map(
    ({ prompt, output }) => (
      <div key={prompt?.id ?? "before-prompt"} className="flow-root min-w-0">
        {prompt && <UserPrompt prompt={prompt} />}
        {output.map((row) => {
          switch (row.kind) {
            case "message":
              return <MessageOutput key={row.item.id} item={row.item} />;
            case "completed":
              return (
                <CompletedActions
                  key={`finished-${row.items[0].id}`}
                  actionGroup={actionGroup}
                  items={row.items}
                />
              );
            case "previews":
              return (
                <div key={`media-${row.id}`} className="my-1 min-w-0 space-y-1">
                  {row.parts.map((part, index) => (
                    <Part key={index} part={part} />
                  ))}
                </div>
              );
            case "running":
              return (
                <ActionOutput
                  key={row.item.id}
                  item={row.item}
                  running
                  actionGroup={actionGroup}
                  current={!live || live.itemId === row.item.id}
                  live={live?.itemId === row.item.id ? live : undefined}
                />
              );
          }
        })}
      </div>
    ),
  );
});

const UserPrompt = memo(function UserPrompt({ prompt }: { prompt: CodexItem }) {
  const original = useRef<HTMLDivElement>(null);
  const parts: CodexPart[] = prompt.content?.length
    ? prompt.content
    : prompt.text
      ? [{ type: "text", text: prompt.text }]
      : [];
  const preview =
    parts
      .filter((part) => !part.imageRef && !attachmentPath(part))
      .map((part) => part.text?.trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/gu, " ") ||
    (parts.length > 1
      ? `${parts.length} attachments`
      : parts.length
        ? "Attachment"
        : "Prompt");
  return (
    <>
      <div ref={original} className={promptStyles.original}>
        <div
          className={`${promptStyles.bubble} ml-auto grid w-fit max-w-[90%] grid-cols-1 gap-1 rounded-lg px-2.5 py-1.5`}
        >
          {parts.map((part, i) => (
            <Part key={i} part={part} />
          ))}
        </div>
      </div>
      <button
        type="button"
        data-agent-prompt={prompt.id}
        aria-label={`Jump to prompt: ${preview}`}
        onClick={(event) => {
          event.stopPropagation();
          const box = event.currentTarget.closest<HTMLElement>(
            '[data-workspace-scroll="managed"]',
          );
          if (box && original.current) {
            box.scrollTop +=
              original.current.getBoundingClientRect().top -
              box.getBoundingClientRect().top;
          }
        }}
        className={`${promptStyles.line} ${promptStyles.chat}`}
        title="Jump to prompt"
      >
        › {preview}
      </button>
    </>
  );
});

function CompletedActions({
  actionGroup,
  items,
}: {
  actionGroup: string;
  items: CodexItem[];
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      name={actionGroup}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
      className="my-1 min-w-0 text-xs text-muted-foreground"
    >
      <summary className="cursor-pointer">
        Completed {items.length} {items.length === 1 ? "action" : "actions"}
      </summary>
      {expanded && (
        <div className="border-l pl-2">
          {items.map((item) => (
            <ActionOutput key={item.id} item={item} />
          ))}
        </div>
      )}
    </details>
  );
}

function SavedOutput({ output }: { output: SavedItem }) {
  const { ref, value, failed, retry } = useHistoryDetail<{ data: CodexItem[] }>(
    "savedOutput",
    output,
  );
  const item = value?.data[0];
  // The host defers only plain command and MCP text. Images arrive as
  // separate references and remain outside the collapsible log.
  if (item) return <ToolOutput item={item} parts={toolContent(item).log} />;
  return (
    <span ref={ref} className="inline-block text-xs">
      {failed || value ? (
        <button type="button" onClick={retry}>
          Retry output
        </button>
      ) : (
        "Loading output…"
      )}
    </span>
  );
}

function ToolOutput({ item, parts }: { item: CodexItem; parts: CodexPart[] }) {
  return (
    <>
      {item.aggregatedOutput && (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
          {item.aggregatedOutput}
        </pre>
      )}
      {parts.map((part, i) => (
        <Part key={i} part={part} />
      ))}
    </>
  );
}

// The current turn can contain many finished Markdown replies. The stream
// replaces only its active item, leaving earlier item references intact.
const MessageOutput = memo(function MessageOutput({
  item,
}: {
  item: CodexItem;
}) {
  if (item.type === "agentMessage" || item.type === "plan" || item.review)
    return (
      <div
        data-agent-message={item.id}
        className="mb-2 min-w-0 leading-relaxed [overflow-wrap:anywhere]"
      >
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
    if (item.imageRef)
      return <SavedImagePreview image={item.imageRef} path={item.savedPath} />;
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
  }
  return null;
});

function ActionOutput({
  item,
  running = false,
  actionGroup,
  current = false,
  live,
}: {
  item: CodexItem;
  running?: boolean;
  actionGroup?: string;
  current?: boolean;
  live?: LiveAction;
}) {
  const [expanded, setExpanded] = useState(false);
  const failure = item.error?.message || item.failure?.message;
  // A public summary is already the short form. The completed group is
  // its only disclosure, while command logs keep their own controls.
  if (item.type === "reasoning") {
    return (
      <div className="my-1 flex min-w-0 items-start gap-1 text-xs text-muted-foreground">
        <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
          {item.summary?.map((line, i) => (
            <Markdown key={i} text={line} streaming={running} />
          ))}
          {failure && <p>{failure}</p>}
        </div>
        {live?.controls}
      </div>
    );
  }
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
    (command || item.tool || item.name || target || toolLabels[item.type]) ??
    item.type.replace(/([a-z])([A-Z])/g, "$1 $2");
  const { log, previews } = toolContent(item);
  const excerpt =
    current && !previews.length && state !== "failed"
      ? actionExcerpt(item, command || live?.detail, log)
      : "";
  const heading =
    current && state !== "failed"
      ? live?.label || item.tool || item.name || toolLabels[item.type] || label
      : label;
  return (
    <details
      name={actionGroup}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="group/action my-1 min-w-0 rounded text-xs text-muted-foreground"
    >
      <summary
        className="flex min-w-0 cursor-pointer list-none items-start gap-1 [&::-webkit-details-marker]:hidden"
        title={excerpt && excerpt !== label ? `${label}\n${excerpt}` : label}
      >
        <ChevronRight className="mt-0.5 size-3 shrink-0 group-open/action:rotate-90" />
        <span className="min-w-0 truncate">
          {!live && state === "running" && "Running · "}
          {state === "failed" &&
            `${item.status && item.status !== "completed" ? item.status : "Failed"} · `}
          {heading}
          {excerpt && excerpt !== heading && (
            <span className="group-open/action:hidden"> · {excerpt}</span>
          )}
        </span>
        {live?.controls}
      </summary>
      {expanded && (
        <>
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
          {item.outputRef ? (
            <SavedOutput output={item.outputRef} />
          ) : (
            <ToolOutput item={item} parts={log} />
          )}
          {item.exitCode != null && <p>Exit code {item.exitCode}</p>}
          {item.changes?.map((change, i) => (
            <div key={i}>
              <p className="break-all">{change.path}</p>
              <CodeBlock code={change.diff} language="diff" />
            </div>
          ))}
          {failure && <p>{failure}</p>}
        </>
      )}
    </details>
  );
}
