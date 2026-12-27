import {
  checkpointPrompt,
  loadComposer,
  pendingPrompt,
  saveComposer,
  repairImportedHint,
  splitLegacyDraft,
  terminalDraftSignature,
} from "./conversation-drafts";

export type Attachment = {
  name: string;
  kind: "file" | "path" | "skill" | "mention" | "chat";
  excerpt?: string;
  path?: string;
  file?: File;
};
export type Draft = { text: string; files: Attachment[] };

type Editor = { draft: Draft; earlier: string[] };
type RecordData = Editor & {
  queue: Draft[];
  version?: number;
  updatedAt?: number;
  chatEdited?: boolean;
  terminalSignature?: string;
  submittedPrompt?: string;
};
type Change<T> = T | ((value: T) => T);
const browserStorage = {
  loadComposer,
  saveComposer,
  checkpointPrompt,
  pendingPrompt,
};
export type ComposerStorage = typeof browserStorage;
const initial = {
  draft: { text: "", files: [] } as Draft,
  earlier: [] as string[],
  queue: [] as Draft[],
  restored: false,
  paused: false,
};

// The terminal owns its live prompt. Both editors share the durable document.
export class ThreadComposer {
  private document = initial;
  private readonly listeners = new Set<() => void>();
  private loaded?: Promise<void>;
  private native?: string;
  private display?: string;
  private signature = "";
  private repaired?: { original: string; latest: string };
  private updatedAt = 0;
  private input?: { readonly value: string };
  private idleSave?: ReturnType<typeof setTimeout>;
  private safetySave?: ReturnType<typeof setTimeout>;
  private observation = 0;
  private submittedPrompt?: string;
  private chatEdited = false;
  private readonly id: string;
  private readonly onError: (message: string) => void;
  private readonly storage: ComposerStorage;
  constructor(
    id: string,
    onError: (message: string) => void,
    storage = browserStorage,
  ) {
    this.id = id;
    this.onError = onError;
    this.storage = storage;
  }

  snapshot = () => this.document;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  load() {
    this.loaded ??= this.restore();
    return this.loaded;
  }
  private async restore() {
    let readFailed = false;
    try {
      const saved = await this.storage.loadComposer<RecordData>(this.id);
      if (saved) {
        this.submittedPrompt ??= saved.submittedPrompt;
        const text = saved.version
          ? saved.draft.text
          : await repairImportedHint(saved.draft.text, saved.terminalSignature);
        const repair =
          (saved.version ?? 0) < 3
            ? await splitLegacyDraft(text, saved.terminalSignature)
            : undefined;
        if (repair)
          this.repaired = { original: saved.draft.text, latest: repair.latest };
        this.signature =
          text === saved.draft.text ? (saved.terminalSignature ?? "") : "";
        this.updatedAt = saved.updatedAt ?? 0;
        // Older records did not remember who last edited the prompt. Prefer
        // saved text over an unsolicited terminal repaint in that case.
        this.chatEdited =
          saved.chatEdited ?? (!!text && !saved.submittedPrompt);
        this.document = {
          ...initial,
          draft: { ...saved.draft, text: repair?.latest ?? text },
          earlier: repair ? [repair.earlier] : (saved.earlier ?? []),
          queue: saved.queue ?? [],
          paused: !!saved.queue?.length,
        };
      }
    } catch {
      readFailed = true;
      this.onError("Could not restore the saved agent draft.");
    }
    const pending = this.storage.pendingPrompt(this.id, this.updatedAt);
    if (pending) {
      this.updatedAt = pending.updatedAt;
      this.chatEdited = true;
      this.submittedPrompt = undefined;
      const { draft, earlier } = this.document;
      const files = draft.files.filter((file) =>
        pending.files.includes(attachmentKey(file)),
      );
      if (files.length !== pending.files.length)
        this.onError(
          "Draft text recovered. Check the attachments before sending.",
        );
      this.document = {
        ...this.document,
        draft: { text: pending.text, files },
        earlier: earlier.filter((text) => text !== pending.text),
      };
      if (!readFailed) this.save();
    }
    this.document = { ...this.document, restored: true };
    this.notify();
  }
  private notify() {
    for (const listener of this.listeners) listener();
  }
  private update(change: Partial<typeof initial>) {
    this.document = { ...this.document, ...change };
    this.updatedAt = Math.max(Date.now(), this.updatedAt + 1);
    if (this.chatEdited && change.draft) {
      const saved = this.storage.checkpointPrompt(this.id, {
        updatedAt: this.updatedAt,
        text: change.draft.text,
        files: change.draft.files.map(attachmentKey),
      });
      if (!saved)
        this.onError(
          "Draft recovery is unavailable. Allow browser storage before refreshing.",
        );
    }
    this.save();
    this.notify();
  }
  private save() {
    const { id, updatedAt } = this;
    const { draft, earlier, queue } = this.document;
    const record: RecordData = {
      version: 5,
      updatedAt,
      chatEdited: this.chatEdited,
      draft,
      earlier,
      queue,
      terminalSignature: this.signature,
      submittedPrompt: this.submittedPrompt,
    };
    this.storage.saveComposer(id, record).then(
      () => {
        if (updatedAt === this.updatedAt)
          this.storage.pendingPrompt(id, updatedAt);
      },
      () => {
        if (updatedAt === this.updatedAt)
          this.onError("Could not save this composer on this device.");
      },
    );
  }
  private editDraft(draft: Draft, earlier = this.document.earlier) {
    ++this.observation;
    this.submittedPrompt = undefined;
    this.chatEdited = true;
    this.update({ draft, earlier });
  }
  // The browser owns the text and selection during typing. Only read the
  // field on a pause, a handoff, or an action that needs the actual draft.
  stageInput(input: { readonly value: string }) {
    ++this.observation;
    this.submittedPrompt = undefined;
    this.chatEdited = true;
    this.input = input;
    clearTimeout(this.idleSave);
    this.idleSave = setTimeout(this.flushInput, 350);
    // Bound the recovery window even if the user types without pausing.
    this.safetySave ??= setTimeout(this.flushInput, 2000);
  }

  private takeDraft() {
    const { draft } = this.document;
    if (!this.input) return draft;
    const { value } = this.input;
    this.input = undefined;
    clearTimeout(this.idleSave);
    clearTimeout(this.safetySave);
    this.safetySave = undefined;
    return { ...draft, text: value };
  }

  flushInput = () => {
    if (this.input) this.editDraft(this.takeDraft());
    return this.document.draft;
  };

  setDraft = (change: Change<Draft>) => {
    const draft = this.takeDraft();
    this.editDraft(typeof change === "function" ? change(draft) : change);
  };

  restoreEarlier(text: string) {
    const { earlier } = this.document;
    if (!earlier.includes(text)) return;
    const draft = this.takeDraft();
    const history = earlier.filter(
      (value) => value !== text && value !== draft.text,
    );
    if (draft.text && draft.text !== text) history.push(draft.text);
    this.editDraft({ ...draft, text }, history);
  }
  discardEarlier(text: string) {
    this.update({
      earlier: this.document.earlier.filter((value) => value !== text),
    });
  }
  setQueue = (change: Change<Draft[]>) =>
    this.update({
      queue:
        typeof change === "function" ? change(this.document.queue) : change,
    });
  setPaused = (paused: boolean) => {
    this.document = { ...this.document, paused };
    this.notify();
  };
  terminalSubmitted(prompt: string) {
    if (!prompt) return;
    ++this.observation;
    this.submittedPrompt = prompt;
    this.load().then(() => {
      if (this.submittedPrompt === prompt) this.update({});
    });
  }
  // A replay may arrive before or after IndexedDB, even with Chat editor open.
  async observe(prompt: string, userEdited: boolean, display: string) {
    const observation = ++this.observation;
    await this.load();
    if (observation !== this.observation) return;
    // Enter can be followed by a repaint of the submitted text before the
    // CLI paints its next prompt. That repaint does not consume the submit.
    const afterSubmit = this.submittedPrompt !== undefined;
    if (afterSubmit && prompt === this.submittedPrompt) return;
    if (afterSubmit) this.submittedPrompt = undefined;
    const edited = afterSubmit || userEdited;
    if (
      (!prompt && !edited) ||
      (!edited && this.native === prompt && this.display === display)
    )
      return;
    const previous = this.native;
    const signature =
      this.display === display
        ? this.signature
        : await terminalDraftSignature(display);
    const known =
      previous === undefined && this.signature && signature === this.signature;
    if (observation !== this.observation) return;
    this.native = prompt;
    this.display = display;
    this.signature = signature;
    if (edited) this.flushInput();
    const { draft, earlier } = this.document;
    if ((!edited && known) || draft.text === prompt) {
      if (afterSubmit) this.update({});
      return;
    }
    const text =
      this.repaired?.original === prompt ? this.repaired.latest : prompt;
    // Keep the original spacing when the CLI replays a soft-wrapped draft.
    if (!edited && draft.text.replace(/\s/g, "") === text.replace(/\s/g, ""))
      return;
    if (edited) this.chatEdited = false;
    const preserveChat = this.chatEdited;
    const active = preserveChat ? draft.text : text;
    const alternative = preserveChat ? text : draft.text;
    const history = earlier.filter((value) => value !== active);
    if (
      !afterSubmit &&
      alternative &&
      alternative !== active &&
      alternative !== previous &&
      !history.includes(alternative)
    )
      history.push(alternative);
    if (preserveChat) {
      if (history.length !== earlier.length) this.update({ earlier: history });
    } else {
      this.update({ draft: { ...draft, text: active }, earlier: history });
    }
  }
}

// Never restore an unrelated, previously attached file by name alone.
function attachmentKey({ kind, name, path, file }: Attachment) {
  return JSON.stringify([kind, name, path, file?.size, file?.lastModified]);
}
