const menu = document.getElementById("notes-menu");
const dialog = document.getElementById("folder-dialog");
const nameField = dialog.querySelector("input");
const confirm = dialog.querySelector("[type=submit]");
const paths = {
  folder:
    "M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  plus: "M5 12h14M12 5v14",
  compose:
    "M10 3H7a5 5 0 0 0-5 5v9a5 5 0 0 0 5 5h9a5 5 0 0 0 5-5v-3M18.18 3.05a2.5 2.5 0 0 1 3.54 3.54L13 15.3l-5 1.3 1.3-5.02z",
  back: "m14 6-6 6 6 6",
  next: "m10 6 6 6-6 6",
  check: "m5 12 4 4 10-10",
  down: "m6 9 6 6 6-6",
  up: "m6 15 6-6 6 6",
  more: "M5 12h.1M12 12h.1M19 12h.1",
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  if (name === "more") path.setAttribute("stroke-width", "3");
  svg.append(path);
  return svg;
}

export const sortOptions = new Map([
  ["manual", "Manual order"],
  ["created-desc", "Created · newest first"],
  ["created-asc", "Created · oldest first"],
  ["edited-desc", "Edited · newest first"],
  ["edited-asc", "Edited · oldest first"],
]);

export function showSortMenu(trigger, view, onChange) {
  showMenu(trigger, "Sort notes", [
    ...Array.from(sortOptions, ([key, label]) => ({
      label,
      role: "menuitemradio",
      checked: view.sort === key,
      action: () => onChange({ sort: key }),
    })),
    {
      label: "Group by folder",
      separator: true,
      icon: "folder",
      role: "menuitemcheckbox",
      checked: view.groupByFolder,
      action: () => onChange({ groupByFolder: !view.groupByFolder }),
    },
  ]);
}

export function showNoteMenu(anchor, { folders, canUnfile, onCreate, onMove }) {
  const entries = [
    {
      label: "Add to folder",
      icon: "folder",
      children: [
        { label: "New folder", icon: "plus", action: onCreate },
        ...[...folders]
          .sort((a, b) =>
            a.title.localeCompare(b.title, undefined, {
              numeric: true,
              sensitivity: "base",
            }),
          )
          .map((folder, index) => ({
            label: folder.title,
            icon: "folder",
            separator: index === 0,
            action: () => onMove(folder.id),
          })),
      ],
    },
  ];
  if (canUnfile)
    entries.push({ label: "Remove from folder", action: () => onMove(null) });
  if (anchor instanceof HTMLElement) {
    const [add, ...other] = entries;
    showMenu(anchor, add.label, [...add.children, ...other]);
  } else showMenu(anchor, "Note actions", entries);
}

export function showFolderMenu(anchor, { onCreate, onRename, onRemove }) {
  showMenu(anchor, "Folder actions", [
    { label: "New note", icon: "compose", action: onCreate },
    { label: "Rename folder", action: onRename },
    { label: "Remove folder", action: onRemove, separator: true },
  ]);
}

function showMenu(anchor, label, entries) {
  const trigger = anchor instanceof HTMLElement ? anchor : null;
  const rect = trigger?.getBoundingClientRect();
  const x = rect?.right ?? anchor.clientX;
  const y = rect ? rect.bottom + 4 : anchor.clientY;
  if (menu.matches(":popover-open")) {
    const sameTrigger = trigger?.getAttribute("aria-expanded") === "true";
    menu.hidePopover();
    if (sameTrigger) return;
  }
  const open = (options, parent) => {
    menu.replaceChildren();
    menu.setAttribute("aria-label", parent?.label ?? label);
    const buttons = [];
    for (const item of options) {
      if (item.separator) menu.append(document.createElement("hr"));
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute("role", item.role || "menuitem");
      if (item.checked !== undefined)
        button.setAttribute("aria-checked", String(item.checked));
      if (item.icon) button.append(icon(item.icon));
      const text = document.createElement("span");
      text.textContent = item.label;
      button.append(text);
      if (item.checked) button.append(icon("check"));
      if (item.children) {
        button.append(icon("next"));
        button.setAttribute("aria-haspopup", "menu");
      }
      button.onclick = () => {
        if (item.children) {
          open(
            [{ label: item.label, icon: "back", back: true }, ...item.children],
            item,
          );
        } else if (item.back) {
          open(entries);
        } else {
          menu.hidePopover();
          item.action();
        }
      };
      buttons.push(button);
      menu.append(button);
    }
    if (!menu.matches(":popover-open")) menu.showPopover();
    const left = trigger ? x - menu.offsetWidth : x;
    menu.style.left = `${Math.max(6, Math.min(left, innerWidth - menu.offsetWidth - 6))}px`;
    const above = (rect?.top ?? y) - menu.offsetHeight - 4;
    const top =
      y + menu.offsetHeight + 6 > innerHeight && above >= 6 ? above : y;
    menu.style.top = `${Math.max(6, Math.min(top, innerHeight - menu.offsetHeight - 6))}px`;
    menu.scrollTop = 0;
    buttons[parent ? 1 : 0].focus({ preventScroll: true });
    menu.onkeydown = (event) => {
      const index = buttons.indexOf(document.activeElement);
      const next = {
        ArrowDown: index + 1,
        ArrowUp: index - 1,
        Home: 0,
        End: buttons.length - 1,
      }[event.key];
      if (typeof next === "number")
        buttons[(next + buttons.length) % buttons.length].focus();
      else if (event.key === "ArrowRight" && options[index]?.children)
        buttons[index].click();
      else if (event.key === "ArrowLeft" && parent) open(entries);
      else if (event.key === "Escape" || event.key === "Tab") {
        menu.hidePopover();
        trigger?.focus({ preventScroll: true });
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
  };
  // Ignore the active trigger until its click toggles the menu. Native
  // light dismissal would close on pointerup and then immediately reopen it.
  const dismiss = () => menu.hidePopover();
  const outside = (event) => {
    if (!menu.contains(event.target) && !trigger?.contains(event.target))
      dismiss();
  };
  const listeners = new AbortController();
  menu.onbeforetoggle = (event) => {
    const expanded = event.newState === "open";
    trigger?.setAttribute("aria-expanded", String(expanded));
    if (!expanded) return listeners.abort();
    const { signal } = listeners;
    document.addEventListener("pointerdown", outside, {
      capture: true,
      signal,
    });
    window.addEventListener("blur", dismiss, { signal });
    window.addEventListener("resize", dismiss, { signal });
  };
  open(entries);
}

export function folderDialog({ folder, remove = false, validate, onConfirm }) {
  const title = remove
    ? "Remove folder"
    : folder
      ? "Rename folder"
      : "New folder";
  dialog.querySelector("h2").textContent = title;
  nameField.value = folder?.title || "";
  nameField.disabled = nameField.hidden = remove;
  nameField.setCustomValidity("");
  nameField.oninput = () => nameField.setCustomValidity("");
  document.getElementById("folder-dialog-hint").hidden = !remove;
  const cancel = dialog.querySelector("[type=button]");
  cancel.onclick = () => dialog.close();
  confirm.textContent = remove ? "Remove" : folder ? "Save" : "Create";
  dialog.querySelector("form").onsubmit = (event) => {
    event.preventDefault();
    const name = nameField.value.trim();
    const error = remove ? null : validate(name);
    if (error) {
      nameField.setCustomValidity(error);
      nameField.reportValidity();
      return;
    }
    dialog.close();
    onConfirm(name);
  };
  dialog.showModal();
  if (remove) cancel.focus();
  else nameField.select();
}

// Touch scrolling and the drag handle must not trigger a note selection.
export function enableNoteLongPress(list, select) {
  let timer,
    held = false;
  const cancel = () => clearTimeout(timer);
  list.addEventListener("pointerdown", (event) => {
    cancel();
    held = false;
    const row = event.target.closest(".note-row");
    if (
      !row ||
      !event.isPrimary ||
      event.pointerType !== "touch" ||
      event.target.closest(".note-grip")
    )
      return;
    timer = setTimeout(() => {
      if (!row.isConnected) return;
      held = true;
      select(row.dataset.noteId);
    }, 450);
  });
  list.addEventListener("pointerup", cancel);
  list.addEventListener("pointercancel", cancel);
  list.addEventListener(
    "contextmenu",
    (event) => {
      if (event.pointerType === "touch" || held) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
  list.addEventListener(
    "click",
    (event) => {
      if (held && event.detail) {
        event.stopPropagation();
        event.preventDefault();
      }
      held = false;
    },
    true,
  );
}
