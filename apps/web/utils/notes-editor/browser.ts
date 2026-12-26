import {
  captureEditorEvent,
  type EditorBookmark,
} from "../automation/field-output";
import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { basicSetup } from "codemirror";
import type {} from "../desktop-app";
import { atomicEditorTheme } from "../../vendor/obsidian-editor/src/atomic-theme";
import { obsidianMarkdown } from "../../vendor/obsidian-editor/src/obsidian/index";
import "../../vendor/obsidian-editor/src/styles/inline-preview.css";
import "../../vendor/obsidian-editor/src/obsidian/obsidian-tokens.css";
import "../../vendor/obsidian-editor/src/obsidian/embeds.css";
import "../../vendor/obsidian-editor/src/obsidian/footnotes.css";
import "../../vendor/obsidian-editor/src/obsidian/inlineTitle.css";
import "../../vendor/obsidian-editor/src/obsidian/linkFixes.css";
import "../../vendor/obsidian-editor/src/obsidian/math.css";
import { createEditorToolbar } from "./toolbar";
import { showTablePicker } from "./table-picker";
import {
  clipboardRows,
  insertTable,
  openCellMenu,
} from "../../vendor/obsidian-editor/src/table-widget";
import "./host.css";

declare global {
  interface Window {
    WorkspaceMarkdownEditor: typeof WorkspaceMarkdownEditor;
  }
}

class WorkspaceMarkdownEditor {
  view: EditorView;
  readonly toolbar: HTMLElement;
  readonly mode = new Compartment();
  // Reuse the extensions while giving each document an independent undo history.
  private readonly formatted;
  private readonly markdown;
  source = false;
  listeners = new Set<() => void>();
  options: {
    placeholder?: string;
    label?: string;
    el: HTMLElement;
    documents?: () => { title: string; notes: string; id: string }[];
    openDocument?: (id: string) => void;
  };
  constructor(options: WorkspaceMarkdownEditor["options"]) {
    this.options = options;
    this.formatted = this.live();
    this.markdown = this.raw();
    this.toolbar = createEditorToolbar((command) => this.exec(command));
    const frame = document.createElement("div");
    frame.className = "workspace-markdown";
    const main = document.createElement("div");
    main.className = "editor-body md-obsidian";
    frame.append(this.toolbar, main);
    options.el.replaceChildren(frame);
    this.view = new EditorView({ parent: main, state: this.state("") });
    this.view.dom.dataset.empty = "true";
    // Use the complete Markdown document and CodeMirror's own undo history,
    // even when only a small portion of the note is rendered in the DOM.
    this.view.contentDOM.addEventListener(captureEditorEvent, (event) => {
      const { view } = this;
      const {
        doc,
        selection: {
          main: { from, to },
        },
      } = view.state;
      const replace = (start: number, text: string) => {
        if (view.state.doc !== doc || view.state.readOnly) return false;
        view.dispatch({
          changes: { from: start, to, insert: text },
          selection: { anchor: start + text.length },
          userEvent: "input",
        });
        return true;
      };
      const bookmark: EditorBookmark = {
        input: doc.sliceString(0, Math.min(doc.length, 16_000)),
        selection: doc.sliceString(from, to),
        insert: (text) => replace(from, text),
        removeLine: (text) =>
          from === to &&
          from >= text.length &&
          doc.sliceString(from - text.length, from) === text &&
          replace(from - text.length, ""),
      };
      (event as CustomEvent).detail.bookmark = bookmark;
    });
    this.view.contentDOM.setAttribute(
      "aria-label",
      options.label ?? "Note text",
    );
    const tableTool =
      this.toolbar.querySelector<HTMLButtonElement>(".editor-tool.table")!;
    const highlightTable = (inside: boolean) => {
      tableTool.title = inside ? "Table options" : "Insert table";
      tableTool.setAttribute("aria-label", tableTool.title);
      tableTool.classList.toggle("in-table", inside);
      for (const tool of this.toolbar.querySelectorAll<HTMLButtonElement>(
        ".heading,.ul,.ol,.task,.quote",
      )) {
        tool.disabled = inside;
      }
    };
    main.addEventListener("focusin", (event) => {
      if (event.target instanceof Element)
        highlightTable(!!event.target.closest(".cm-atomic-table-cell-source"));
    });
    main.addEventListener("focusout", (event) => {
      if (
        !(event.relatedTarget instanceof Node) ||
        !main.contains(event.relatedTarget)
      )
        highlightTable(false);
    });
    main.addEventListener(
      "paste",
      (event) => {
        if (
          this.source ||
          event.target !== this.view.contentDOM ||
          !this.view.state.selection.main.empty
        )
          return;
        const text = event.clipboardData?.getData("text/plain");
        if (!text?.includes("\t") || !text.trim().includes("\n")) return;
        if (
          this.view.state.doc
            .lineAt(this.view.state.selection.main.to)
            .text.trim()
        )
          return;
        const rows = clipboardRows(text);
        if (
          rows.length < 2 ||
          rows[0].length < 2 ||
          rows.some((row) => row.length !== rows[0].length)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        insertTable(this.view, rows, false);
      },
      true,
    );
    main.addEventListener(
      "keydown",
      (event) => {
        if (
          event.ctrlKey &&
          event.target === this.view.contentDOM &&
          !event.shiftKey &&
          !event.altKey &&
          !event.isComposing &&
          event.key.toLowerCase() === "y"
        ) {
          event.preventDefault();
          event.stopPropagation();
          redo(this.view);
        }
      },
      true,
    );
    this.view.contentDOM.setAttribute("role", "textbox");
    this.view.contentDOM.setAttribute("aria-multiline", "true");
    const dropHint = document.createElement("div");
    dropHint.className = "workspace-file-drop";
    dropHint.textContent = "Drop files to insert links";
    dropHint.hidden = true;
    dropHint.setAttribute("role", "status");
    main.append(dropHint);
    let blockedTimer = 0;
    const nativeFilePath = () => {
      try {
        return window.parent.inboxZeroDesktop?.getDroppedFilePath;
      } catch {
        return null;
      }
    };
    const isFileDrag = (event: DragEvent) =>
      event.dataTransfer?.types.some((type) =>
        ["Files", "text/uri-list"].includes(type),
      );
    main.addEventListener(
      "dragover",
      (event) => {
        if (!isFileDrag(event) || !event.dataTransfer) return;
        window.clearTimeout(blockedTimer);
        event.preventDefault();
        event.stopPropagation();
        const types = event.dataTransfer.types;
        const canReadPath =
          nativeFilePath() ||
          types.includes("text/uri-list") ||
          types.includes("text/plain");
        event.dataTransfer.dropEffect = canReadPath ? "copy" : "none";
        dropHint.dataset.blocked = String(!canReadPath);
        dropHint.textContent = canReadPath
          ? "Drop files to insert links"
          : "⊘  This browser doesn’t share the folder path";
        dropHint.hidden = false;
      },
      true,
    );
    main.addEventListener("dragleave", (event) => {
      if (
        !(event.relatedTarget instanceof Node) ||
        !main.contains(event.relatedTarget)
      )
        dropHint.hidden = true;
    });
    main.addEventListener(
      "drop",
      (event) => {
        window.clearTimeout(blockedTimer);
        dropHint.hidden = true;
        if (!event.dataTransfer || !isFileDrag(event)) return;
        const files = Array.from(event.dataTransfer.files);
        const urls = (
          event.dataTransfer.getData("text/uri-list") ||
          (files.length ? event.dataTransfer.getData("text/plain") : "")
        )
          .split(/\r?\n/)
          .map(toLocalFileUrl)
          .filter((url): url is string => Boolean(url));
        if (!files.length && !urls.length) return;
        event.preventDefault();
        event.stopPropagation();
        const links = files.length
          ? files.flatMap((file, index) => {
              let path: string | undefined;
              try {
                path = nativeFilePath()?.(file);
              } catch {}
              const url =
                toLocalFileUrl(path) ||
                (urls.length === files.length ? urls[index] : undefined);
              return url ? [markdownFileLink(file.name, url)] : [];
            })
          : urls.map((url) => {
              const name =
                new URL(url).pathname.split("/").filter(Boolean).at(-1) || url;
              let label = name;
              try {
                label = decodeURIComponent(name);
              } catch {}
              return markdownFileLink(label, url);
            });
        if (
          !links.length ||
          (files.length > 0 && links.length < files.length)
        ) {
          dropHint.textContent = links.length
            ? "⊘  Some folder paths are unavailable"
            : "⊘  This drop doesn’t include a folder path";
          dropHint.dataset.blocked = "true";
          dropHint.hidden = false;
          blockedTimer = window.setTimeout(() => {
            dropHint.hidden = true;
            delete dropHint.dataset.blocked;
            dropHint.textContent = "Drop files to insert links";
          }, 2200);
          if (!links.length) return;
        }
        const { state } = this.view;
        const position = this.view.posAtCoords({
          x: event.clientX,
          y: event.clientY,
        });
        const line = state.doc.lineAt(position ?? state.selection.main.head);
        const onTitle = line.number === 1 && /^#(?:\s|$)/.test(line.text);
        const from = onTitle
          ? line.to
          : (position ?? state.selection.main.head);
        const before = state.sliceDoc(line.from, from);
        const after = state.sliceDoc(from, line.to);
        const insert =
          (onTitle ? "\n" : before && !/\s$/.test(before) ? " " : "") +
          links.join("\n") +
          (after && !/^\s/.test(after) ? " " : "");
        this.view.dispatch({
          changes: { from, insert },
          selection: { anchor: from + insert.length },
          scrollIntoView: true,
          userEvent: "input.drop",
        });
        this.view.focus();
      },
      true,
    );
  }
  live() {
    const documents = () => this.options.documents?.() ?? [];
    const find = (target: string) =>
      documents().find(
        (note) => note.title.toLocaleLowerCase() === target.toLocaleLowerCase(),
      );
    return obsidianMarkdown({
      wikiLinks: {
        suggest: async (query) =>
          documents()
            .filter((note) =>
              note.title
                .toLocaleLowerCase()
                .includes(query.toLocaleLowerCase()),
            )
            .map((note) => ({ target: note.title, label: note.title })),
        resolve: async (target) => {
          const note = find(target);
          return note
            ? { target, label: note.title, status: "resolved" as const }
            : null;
        },
        onOpen: (target) => {
          const note = find(target);
          if (note) this.options.openDocument?.(note.id);
        },
        openOnClick: true,
      },
      embeds: { resolveEmbed: (target) => find(target)?.notes ?? null },
      onLinkClick: (url) => {
        try {
          const parsed = new URL(url, location.href);
          if (["https:", "http:", "mailto:"].includes(parsed.protocol))
            window.open(parsed.href, "_blank", "noopener,noreferrer");
          else if (parsed.protocol === "file:") {
            const popup = this.popover("Local folder");
            const field = document.createElement("input");
            field.readOnly = true;
            field.value = parsed.href;
            field.setAttribute("aria-label", "Local folder URL");
            const copy = document.createElement("button");
            copy.type = "button";
            copy.textContent = "Copy folder link";
            copy.onclick = () => {
              navigator.clipboard.writeText(parsed.href).then(
                () => {
                  copy.textContent = "Copied";
                },
                () => {
                  field.select();
                },
              );
            };
            popup.append(field, copy);
            popup.showPopover();
            field.select();
          }
        } catch {}
      },
    });
  }
  state(doc: string) {
    return EditorState.create({
      doc,
      extensions: [
        EditorView.contentAttributes.of({
          "data-placeholder": this.options.placeholder || "Title",
        }),
        this.mode.of(this.source ? this.markdown : this.formatted),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const doc = update.state.doc;
          update.view.dom.dataset.empty = String(
            doc.length <= 2 && ["", "#"].includes(doc.toString().trim()),
          );
          for (const listener of this.listeners) listener();
        }),
      ],
    });
  }
  raw() {
    // Use the same complete keyboard/search/history setup in both modes.
    return [
      basicSetup,
      EditorView.lineWrapping,
      atomicEditorTheme,
      markdown({ base: markdownLanguage }),
    ];
  }
  getMarkdown() {
    return this.view.state.doc.toString();
  }
  setMarkdown(value: string) {
    this.view.setState(this.state(value));
    this.view.dom.dataset.empty = String(["", "#"].includes(value.trim()));
  }
  on(event: string, listener: () => void) {
    if (event === "change") this.listeners.add(listener);
  }
  isMarkdownMode() {
    return this.source;
  }
  changeMode(mode: string) {
    if (this.source === (mode === "markdown")) return;
    this.source = mode === "markdown";
    this.view.dispatch({
      effects: this.mode.reconfigure(
        this.source ? this.markdown : this.formatted,
      ),
    });
    this.view.focus();
  }
  focus() {
    this.view.focus();
  }
  moveCursorToStart() {
    this.setSelection(0, 0);
  }
  getSelection() {
    const { anchor, head } = this.view.state.selection.main;
    return [anchor, head];
  }
  setSelection(anchor: number, head: number) {
    const length = this.view.state.doc.length;
    this.view.dispatch({
      selection: EditorSelection.single(
        Math.min(anchor, length),
        Math.min(head, length),
      ),
    });
  }
  exec(command: string) {
    if (command === "undo") return undo(this.view);
    if (command === "redo") return redo(this.view);
    const { from, to } = this.view.state.selection.main;
    const doc = this.view.state.doc;
    const active = document.activeElement;
    const cell =
      active instanceof HTMLElement &&
      this.view.dom.contains(active) &&
      active.matches(".cm-atomic-table-cell-source")
        ? active
        : null;
    if (command === "table") {
      const tool =
        this.toolbar.querySelector<HTMLElement>(".editor-tool.table")!;
      const rect = tool.getBoundingClientRect();
      if (cell?.parentElement)
        openCellMenu(this.view, cell.parentElement, rect.left, rect.bottom + 4);
      else
        showTablePicker(
          this.view,
          this.popover("Insert table"),
          tool,
          this.source,
        );
      return;
    }
    const selection = cell && window.getSelection();
    const cellRange = selection?.rangeCount
      ? selection.getRangeAt(0).cloneRange()
      : null;
    const updateCell = (text: string) => {
      if (
        !cell ||
        !cellRange ||
        !cell.isConnected ||
        !cell.contains(cellRange.commonAncestorContainer)
      )
        return;
      cell.focus();
      cellRange.deleteContents();
      const node = document.createTextNode(text);
      cellRange.insertNode(node);
      selection?.collapse(node, text.length);
      cell.dispatchEvent(new InputEvent("input", { bubbles: true }));
    };
    if (command === "heading") {
      const menu = this.popover("Headings");
      for (let level = 1; level <= 6; level++) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `Heading ${level}`;
        button.onclick = () => {
          menu.hidePopover();
          this.exec(`h${level}`);
        };
        menu.append(button);
      }
      menu.showPopover();
      return;
    }
    if (command === "link") {
      const popup = this.popover("Insert link");
      const form = document.createElement("form");
      const label = document.createElement("input");
      label.value = cellRange?.toString() ?? doc.sliceString(from, to);
      label.placeholder = "Link text";
      label.setAttribute("aria-label", "Link text");
      const url = document.createElement("input");
      url.type = "url";
      url.required = true;
      url.placeholder = "https://";
      url.setAttribute("aria-label", "Link URL");
      const add = document.createElement("button");
      add.type = "submit";
      add.textContent = "Insert link";
      form.append(label, url, add);
      popup.append(form);
      form.onsubmit = (event) => {
        event.preventDefault();
        const insert = `[${(label.value || url.value).replace(/[[\]]/g, "\\$&")}](${url.value.replace(/\)/g, "%29")})`;
        popup.hidePopover();
        if (cell) return updateCell(insert);
        this.view.dispatch({
          changes: { from, to, insert },
          userEvent: "input",
        });
        this.view.focus();
      };
      popup.showPopover();
      url.focus();
      return;
    }
    let start = from,
      end = to,
      insert = doc.sliceString(from, to),
      caret = 0;
    const inline: Record<string, string> = {
      bold: "**",
      italic: "*",
      code: "`",
    };
    if (inline[command]) {
      const marker = inline[command];
      if (cell) {
        const value = cellRange?.toString() || cell.textContent || "";
        if (cellRange?.collapsed) cellRange.selectNodeContents(cell);
        return updateCell(marker + value + marker);
      }
      insert = marker + insert + marker;
      caret = marker.length;
    } else {
      start = doc.lineAt(from).from;
      end = doc.lineAt(to).to;
      const prefixes: Record<string, string> = {
        h1: "# ",
        h2: "## ",
        h3: "### ",
        h4: "#### ",
        h5: "##### ",
        h6: "###### ",
        ul: "- ",
        ol: "1. ",
        task: "- [ ] ",
        quote: "> ",
      };
      const prefix = prefixes[command];
      if (!prefix) return;
      insert = doc
        .sliceString(start, end)
        .split("\n")
        .map((line) =>
          command.startsWith("h")
            ? prefix + line.replace(/^#{1,6}\s+/, "")
            : line.startsWith(prefix)
              ? line.slice(prefix.length)
              : prefix + line,
        )
        .join("\n");
      caret = Math.min(prefix.length, insert.length);
    }
    this.view.dispatch({
      changes: { from: start, to: end, insert },
      selection: {
        anchor: start + caret,
        head: start + insert.length - (inline[command]?.length ?? 0),
      },
      userEvent: "input",
    });
    this.view.focus();
  }
  popover(label: string) {
    const popup = document.createElement("div");
    popup.className = "workspace-editor-popover";
    popup.setAttribute("popover", "auto");
    popup.setAttribute("aria-label", label);
    const rect = this.options.el.getBoundingClientRect();
    popup.style.left = `${Math.max(8, Math.min(rect.left + 8, innerWidth - 240))}px`;
    popup.style.top = `${rect.top + 42}px`;
    this.options.el.append(popup);
    popup.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState === "closed") popup.remove();
    });
    return popup;
  }
}

function toLocalFileUrl(value?: string | null) {
  const path = value?.trim().replace(/^"(.*)"$/, "$1");
  if (!path) return;
  try {
    if (/^file:\/\//i.test(path)) {
      const url = new URL(path);
      return url.href.replace(/[()]/g, (character) =>
        character === "(" ? "%28" : "%29",
      );
    }
    if (!/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(path)) return;
    const portable = path.replaceAll("\\", "/");
    const encoded = portable
      .split("/")
      .map((part, index) =>
        index === 0 && /^[a-z]:$/i.test(part)
          ? part
          : encodeURIComponent(part).replace(/[()]/g, (character) =>
              character === "(" ? "%28" : "%29",
            ),
      )
      .join("/");
    return new URL(
      encoded.startsWith("//")
        ? `file:${encoded}`
        : `file:///${encoded.replace(/^\//, "")}`,
    ).href;
  } catch {}
}

function markdownFileLink(name: string, url: string) {
  const folder = new URL(".", url).href;
  return `[${name.replace(/[\r\n]+/g, " ").replace(/[\\[\]]/g, "\\$&")}](${folder})`;
}

window.WorkspaceMarkdownEditor = WorkspaceMarkdownEditor;
