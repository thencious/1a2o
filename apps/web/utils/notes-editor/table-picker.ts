import type { EditorView } from "@codemirror/view";
import { insertTable } from "../../vendor/obsidian-editor/src/table-widget";

const columns = 8;
const rows = 6;

function dimensions(width: number, height: number) {
  return `${width} column${width === 1 ? "" : "s"}, ${height} row${height === 1 ? "" : "s"}`;
}

export function showTablePicker(
  view: EditorView,
  popup: HTMLElement,
  anchor: HTMLElement,
  source: boolean,
) {
  const doc = view.state.doc;
  const label = document.createElement("div");
  label.className = "table-size";
  const cells = document.createElement("div");
  cells.className = "table-picker";
  cells.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;
  const buttons: HTMLButtonElement[] = [];
  function select(index: number) {
    const x = index % columns;
    const y = Math.floor(index / columns);
    label.textContent = dimensions(x + 1, y + 1);
    buttons.forEach((button, i) => {
      button.classList.toggle(
        "included",
        i % columns <= x && Math.floor(i / columns) <= y,
      );
      button.tabIndex = index === i ? 0 : -1;
    });
  }
  for (let i = 0; i < columns * rows; i++) {
    const width = (i % columns) + 1;
    const height = Math.floor(i / columns) + 1;
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", dimensions(width, height));
    button.onpointerenter = button.onfocus = () => select(i);
    button.onclick = () => {
      popup.hidePopover();
      if (doc !== view.state.doc) return;
      insertTable(
        view,
        Array.from({ length: height }, () => new Array<string>(width).fill("")),
        source,
      );
    };
    buttons.push(button);
    cells.append(button);
  }
  popup.onkeydown = (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      popup.hidePopover();
      view.focus();
      return;
    }
    const offset: Record<string, number> = {
      ArrowDown: columns,
      ArrowUp: -columns,
      ArrowLeft: -1,
      ArrowRight: 1,
    };
    if (!Object.hasOwn(offset, event.key)) return;
    event.preventDefault();
    const index = buttons.findIndex((button) => button.tabIndex === 0);
    buttons[index + offset[event.key]]?.focus();
  };
  popup.classList.add("workspace-table-picker");
  popup.append(label, cells);
  popup.showPopover();
  const rect = anchor.getBoundingClientRect();
  popup.style.left = `${Math.max(6, Math.min(rect.left, innerWidth - popup.offsetWidth - 6))}px`;
  popup.style.top = `${Math.max(6, Math.min(rect.bottom + 3, innerHeight - popup.offsetHeight - 6))}px`;
  buttons[2 * columns + 2].focus({ preventScroll: true });
}
