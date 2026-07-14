# Kanban Resize

An Obsidian companion plugin for [mgmeyers/obsidian-kanban](https://github.com/mgmeyers/obsidian-kanban) that adds:

1. **Drag-to-resize columns** with per-list persistence.
2. **A reset icon** in each list header once you have a custom width.
3. **A maximize toggle** that expands one list to the full board width and hides the rest.
4. **Optional linked-note previews** rendered inline under task cards when a list is maximized (off by default).

Built as a separate plugin so it survives Kanban plugin updates without needing to re-patch.

## Install

Manual install:

1. Clone or download this repository.
2. Copy the folder into your vault at `.obsidian/plugins/kanban-resize/`, keeping this exact structure:
   ```
   .obsidian/plugins/kanban-resize/
     manifest.json
     main.js
     styles.css
   ```
3. In Obsidian, open Settings → Community Plugins, refresh the list, and enable **Kanban Resize**.

Or from the command line:

```bash
VAULT=/path/to/your/vault
mkdir -p "$VAULT/.obsidian/plugins/kanban-resize"
cp manifest.json main.js styles.css "$VAULT/.obsidian/plugins/kanban-resize/"
```

## Usage

### Resize a column

Hover over the right edge of any Kanban list. The cursor changes to a horizontal resize cursor. Drag to the width you want. Release. The width is saved per-list, keyed by the Kanban file path and the list title.

Widths are bounded between 150 and 1600 pixels.

### Reset a column width

Once a list has a custom width, a ↺ icon appears in the list header next to the ⛶ maximize icon. Click it to restore the default width. You can also double-click the drag handle on the right edge as a shortcut.

### Maximize a column

Click the ⛶ icon in a list header to expand that list to the full board width and hide the others. Click ✕ (same icon slot) to restore. Useful during a meeting or walkthrough where you want to focus on one list.

While a list is maximized, the resize handle and reset icon are hidden. Both features are compatible with Kanban's own column-collapse capability, which still works normally.

### Linked-note previews (optional)

Off by default. When enabled in the plugin settings, maximizing a list will render an inline preview of any note that a task card links to (via `[[Wiki Link]]`). Handy when walking through tasks that reference deeper design documents or meeting notes.

Settings:
- **Preview character limit** (default 4000) — how much of the linked note is rendered.
- **Preview max height (px)** (default 400) — cap on the preview block; content scrolls beyond this height.

## Commands

Everything is bindable to a hotkey via Obsidian's Command Palette. Search for "Kanban Resize" to see:

- Reset width of focused list
- Reset all custom list widths
- Toggle maximize on focused list
- Clear maximized list
- Toggle linked-note previews

## Compatibility

- Tested against Kanban plugin classes: `kanban-plugin__lane-wrapper`, `kanban-plugin__lane`, `kanban-plugin__lane-header-wrapper`, `collapse-horizontal`.
- Namespaced CSS under `kanban-resize-*` to avoid conflicts with Kanban's own styles.
- Works alongside Kanban's built-in column collapse: collapsing a resized list restores Kanban's collapsed width; expanding restores your saved width.

## Development

The plugin ships as plain ES2020+ JavaScript loaded directly by Obsidian, no build step required. Files:

- `manifest.json` — Obsidian plugin manifest.
- `main.js` — plugin logic. Entry point exports a `Plugin` subclass.
- `styles.css` — auto-loaded by Obsidian.

Iterate by editing files in-place inside your vault's plugin directory, then toggle the plugin off and on in Settings → Community Plugins to reload.

## License

MIT
