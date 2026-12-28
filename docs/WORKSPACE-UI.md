# 1a2o workspace UI

The web app, Windows window, Android WebView and offline editors use one stylesheet for visual decisions. Change the values in [workspace-colors.css](../apps/web/public/open-todo-zero/workspace-colors.css). [globals.css](../apps/web/styles/globals.css) imports that file for React. Tasks and Notes load it directly, including when offline.

## Choose the control

| Need | Use |
| --- | --- |
| Primary action | [Button](../apps/web/components/ui/button.tsx) with the default variant. Use `primaryPill` or `workspace-primary` for the same treatment on a custom trigger or a standalone link. |
| Secondary or destructive action | `variant="outline"`, `"ghost"`, `"destructive"` or `"destructiveSoft"`. Keep a visible focus indicator and give icon buttons an accessible name. |
| Switch between views | [ViewSwitcher](../apps/web/components/workspace/ViewSwitcher.tsx) for mutually exclusive choices, as in Calendar and Agents. Use [FilterTabs](../apps/web/components/workspace/FilterTabs.tsx) for filters. |
| Input | [Input](../apps/web/components/ui/input.tsx), [Textarea](../apps/web/components/ui/textarea.tsx) or [Select](../apps/web/components/ui/select.tsx). A plain control can use `ui-field`. For a search field, put `ui-search` on the wrapper containing the icon, text and clear button. |
| Dialog, popover, menu, checkbox, switch or card | The corresponding component in [components/ui](../apps/web/components/ui). A portalled surface gets its colors from the document root. |
| Classification, app or status | [LabelChip](../apps/web/components/workspace/LabelChip.tsx) for categories and [networkBadge](../apps/web/utils/beeper/network.ts) for apps. Use status text alongside color when the color conveys meaning. |

## Scale

| Role | Value |
| --- | --- |
| Page title (`ui-title`), section heading | 18, 16 px |
| Body, compact label, small print, caption | 14, 13, 12, 11 px |
| Spacing (`--ui-space-1` through `--ui-space-4`) | 4, 8, 12, 16 px |
| Compact button, toolbar, form field, large or touch control | 28, 32, 36, 40 px |
| Small corner, field, panel, dialog | 6, 8, 12, 16 px |

Use Inter for interface text, monospace for code and terminal content. Primary actions are charcoal on light and white on dark. Inputs have a separate surface, outline and focus ring. Preserve square hit areas for icon-only controls. Style the container of a grouped control once.

When a control sits inside a rounded corner, give it equal space on both edges and subtract that space from the outer radius. In the image viewer, the 16 px window radius and 4 px inset give the toolbar buttons a 12 px hover radius.

## Color and theme changes

Use the role of a color at the call site. Tailwind uses HSL channels so opacity modifiers work. CSS modules and the editors can use complete colors.

| Tailwind | CSS |
| --- | --- |
| `bg-background`, `bg-card`, `bg-popover`, `bg-field` | `--ui-canvas`, `--ui-card`, `--ui-popup`, `--ui-field` |
| `text-foreground`, `text-muted-foreground` | `--ui-text`, `--ui-muted` |
| `bg-muted`, `bg-accent` | `--ui-hover`, `--ui-selected` |
| `border-border`, `border-input`, `ring-ring` | `--ui-divider`, `--ui-outline`, `--ui-focus` |
| `bg-action`, `text-action-foreground` | `--ui-action`, `--ui-on-action` |

The root uses the resolved theme. Mail account and conversation boundaries recompute the surface colors from the owning account or network. Keep the corresponding foreground and background together, including in Home. Provider label colors, event hues, agent portraits, presence rings and sender-authored content have their own meaning.

Dialogs, menus, tooltips and popovers share the workspace background in both themes. `bg-popover` and `--ui-popup` resolve to that background. Tooltip labels inherit the popup foreground and shortcut keys use `Kbd`. Borders and shadows separate floating windows from the page. Use `Card` for brighter sections inside a window, as in Settings and the rule editor.

A closed picker is an input. Use `<Button variant="field">` or `ui-field` on its trigger. Compact custom controls that handle their own spacing can use `bg-field` or `--ui-field`. The open list uses the menu background.

The light workspace uses a soft grey canvas with brighter cards and writing areas. Keep inputs, hover and selection distinguishable from the canvas. Compare tinted surfaces side by side in both themes. Near white, the same HSL saturation can look much fainter. Use the dark surface as the reference for perceived hue and chroma. Combined conversations share the single-network palette so the last gradient stop matches the selected sender.

The terminal needs concrete RGB values. [AgentAvatar](../apps/web/app/%28app%29/%5BemailAccountId%5D/agents/AgentAvatar.tsx) pairs each dark surface with a light shade matched in OKLab for the picker, Chat and CLI. Apply theme changes in place to retain terminal scrollback, text selections and drafts. [workspace-theme.js](../apps/web/public/open-todo-zero/workspace-theme.js) follows the host theme inside retained editor documents. Increment the [manifest version](../apps/web/public/open-todo-zero/offline-assets.json) when changing cached styles and rebuild the Markdown bundle after editing its source.

## Desktop and phone input

Keep the feature component, data and commands shared. [useMobileWorkspace](../apps/web/hooks/useMobileWorkspace.ts) chooses the compact layout for Android and narrow windows. [PhoneTabs](../apps/web/components/workspace/PhoneTabs.tsx) reads the desktop tab registry and order, including when the paired Agents editor renders the dock. [useTagBar](../apps/web/components/workspace/useTagBar.tsx) controls visibility independently of Mail and Messages filters.

| Desktop interaction | Touch interaction | Shared implementation |
| --- | --- | --- |
| Click a row | Tap the row | Use the existing open handler |
| Ctrl-click or Cmd-click a selectable row | Hold to start selection, then tap or hold to toggle | [useRowSelectionGesture](../apps/web/hooks/useRowSelectionGesture.ts) and [useListSelection](../apps/web/hooks/useListSelection.ts) |
| Right-click | Hold for the context menu | [ContextMenuTrigger](../apps/web/components/ui/context-menu.tsx). On selectable rows, selection takes precedence and the toolbar shows applicable actions |
| Drag a tab or tag | Hold and choose a direction | [MoveMenuItems](../apps/web/components/workspace/MoveMenuItems.tsx) uses the same order and save handler |
| Escape | Android Back | [handlePhoneBack](../apps/web/components/workspace/phone-back.ts) calls the active pane's dismissal control |

[workspace-input.mjs](../apps/web/public/open-todo-zero/workspace-input.mjs) owns the hold timer, movement threshold, cancellation and suppression of the click generated on release. The React hook and Notes both use it. Keep controls, text editing and drag grips outside row gestures. Mark custom controls with `data-row-control`. Add editor dependencies to the [offline manifest](../apps/web/public/open-todo-zero/offline-assets.json) before their consumers and increment its version when files change.

## Visual checks

Run `node scripts/mobile/workspace-browser-test.mjs`, `node scripts/screenshots/phone-layout-test.mjs` and `node scripts/mobile/notes-browser-test.mjs` to check the dock, touch selection and the live and cached Notes editor with synthetic data.

After building the app, run `node scripts/screenshots/home-browser-test.mjs chrome --themes` from the repository root. It uses synthetic data, switches between light and dark while a draft is open, checks text contrast on representative surfaces and saves pairs of screenshots in `.context/qa/home`. Inspect the screenshots, including terminal and conversation text, selected rows and form fields. Run `node scripts/editor/list-spacing-browser-test.mjs` when changing editor geometry.

To inspect additional pages, set `SCREENSHOT_OUTPUT_DIR` to a local QA directory and `SCREENSHOT_THEME` to `light` or `dark`, then run `node scripts/screenshots/capture.mjs controls contacts rules chat usage bulk-unsubscribe`. The optional `controls` sheet renders the live components, selects an option through a menu, and leaves a field focused. The default output directory is the public documentation gallery. Only use synthetic data there.
