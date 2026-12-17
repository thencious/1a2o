import {
  loadComposer,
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
  terminalSignature?: string;
  submittedPrompt?: string;
};
type Change<T> = T | ((value: T) => T);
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
  private listeners = new Set<() => void>();
  private loaded?: Promise<void>;
  private native?: string;
  private display?: string;
  private signature = "";
  private repaired?: { original: string; latest: string };
  private revision = 0;
  private observation = 0;
  private submittedPrompt?: string;
  private chatEdited = false;
  constructor(
    private id: string,
    private onError: (message: string) => void,
  ) {}

  snapshot = () => this.document;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  load() {
    return (this.loaded ??= this.restore());
  }
  private async restore() {
    try {
      const saved = await loadComposer<RecordData>(this.id);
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
        this.document = {
          ...initial,
          draft: { ...saved.draft, text: repair?.latest ?? text },
          earlier: repair ? [repair.earlier] : (saved.earlier ?? []),
          queue: saved.queue ?? [],
          paused: !!saved.queue?.length,
        };
      }
    } catch {
      this.onError("Could not restore the saved agent draft.");
    }
    this.document = { ...this.document, restored: true };
    this.notify();
  }
  private notify() {
    for (const listener of this.listeners) listener();
  }
  private update(change: Partial<typeof initial>) {
    this.document = { ...this.document, ...change };
    this.notify();
    void this.save(++this.revision).catch(() =>
      this.onError("Could not save this composer on this device."),
    );
  }
  private async save(revision: number) {
    const signature =
      this.display === undefined
        ? this.signature
        : await terminalDraftSignature(this.display);
    if (revision !== this.revision) return;
    this.signature = signature;
    const { draft, earlier, queue } = this.document;
    await saveComposer(this.id, {
      version: 4,
      draft,
      earlier,
      queue,
      terminalSignature: signature,
      submittedPrompt: this.submittedPrompt,
    });
  }
  setComposer = (change: (editor: Editor) => Editor) => {
    const { draft, earlier } = change(this.document);
    this.submittedPrompt = undefined;
    this.chatEdited = true;
    this.update({ draft, earlier });
  };
  setDraft = (change: Change<Draft>) =>
    this.setComposer((current) => ({
      ...current,
      draft: typeof change === "function" ? change(current.draft) : change,
    }));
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
    void this.load().then(() => {
      if (this.submittedPrompt === prompt) this.update({});
    });
  }
  // A replay may arrive before or after IndexedDB, even with Chat editor open.
  async observe(prompt: string, edited: boolean, display: string) {
    const observation = ++this.observation;
    await this.load();
    if (observation !== this.observation) return;
    // Enter can be followed by a repaint of the submitted text before the
    // CLI paints its next prompt. That repaint does not consume the submit.
    const afterSubmit = this.submittedPrompt !== undefined;
    if (afterSubmit && prompt === this.submittedPrompt) return;
    if (afterSubmit) {
      this.submittedPrompt = undefined;
      edited = true;
    }
    if (
      (!prompt && !edited) ||
      (!afterSubmit && this.native === prompt && this.display === display)
    )
      return;
    const previous = this.native;
    const known =
      previous === undefined &&
      this.signature &&
      (await terminalDraftSignature(display)) === this.signature;
    if (observation !== this.observation) return;
    this.native = prompt;
    this.display = display;
    const { draft, earlier } = this.document;
    if ((!afterSubmit && known) || draft.text === prompt) {
      if (afterSubmit) this.update({});
      return;
    }
    const text =
      this.repaired?.original === prompt ? this.repaired.latest : prompt;
    // Keep the original spacing when the CLI replays a soft-wrapped draft.
    if (!edited && draft.text.replace(/\s/g, "") === text.replace(/\s/g, ""))
      return;
    const preserveChat = !edited && this.chatEdited;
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
    this.update({ draft: { ...draft, text: active }, earlier: history });
    if (edited) this.chatEdited = false;
  }
}
