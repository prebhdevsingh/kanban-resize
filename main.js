'use strict';

const { Plugin, PluginSettingTab, Setting, MarkdownRenderer, Component, TFile, Notice } = require('obsidian');

const LANE_WRAPPER_CLASS = 'kanban-plugin__lane-wrapper';
const LANE_CLASS = 'kanban-plugin__lane';
const HEADER_CLASS = 'kanban-plugin__lane-header-wrapper';
const SETTINGS_BTN_WRAPPER_CLASS = 'kanban-plugin__lane-settings-button-wrapper';
const LANE_TITLE_CLASS = 'kanban-plugin__lane-title-text';
const BOARD_CLASS = 'kanban-plugin__board';
const ITEM_CLASS = 'kanban-plugin__item';

const MAXIMIZE_BTN_CLASS = 'kanban-resize-maximize-btn';
const RESET_BTN_CLASS = 'kanban-resize-reset-btn';
const RESIZE_HANDLE_CLASS = 'kanban-resize-handle';
const CUSTOM_WIDTH_CLASS = 'kanban-resize-has-custom-width';
const MAXED_LANE_CLASS = 'kanban-resize-maximized';
const WRAPPER_HAS_MAXED_CLASS = 'kanban-resize-wrapper-maximized';
const BOARD_HAS_MAXED_CLASS = 'kanban-resize-board-has-maximized';
const PREVIEW_CLASS = 'kanban-resize-preview';

const ICON_RESET = '↺';
const ICON_MAX = '⛶';
const ICON_MIN = '×';

const MIN_LANE_WIDTH = 150;
const MAX_LANE_WIDTH = 1600;

const DEFAULT_SETTINGS = {
  showMaximizeButton: true,
  showLinkedNotePreviews: false,
  previewMaxChars: 4000,
  previewMaxHeightPx: 400,
  laneWidths: {},
};

module.exports = class KanbanResizePlugin extends Plugin {
  async onload() {
    console.log('[kanban-resize] loaded');

    const stored = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
    this.settings.laneWidths = Object.assign({}, DEFAULT_SETTINGS.laneWidths, stored.laneWidths || {});

    this.previewComponents = new Set();

    this.injectAll = this.injectAll.bind(this);
    this.debouncedInject = debounce(this.injectAll, 100);
    this.debouncedRefreshPreviews = debounce(() => this.refreshPreviewsInMaximized(), 200);

    this.registerEvent(this.app.workspace.on('layout-change', this.debouncedInject));
    this.registerEvent(this.app.workspace.on('active-leaf-change', this.debouncedInject));
    this.registerEvent(this.app.workspace.on('file-open', this.debouncedInject));

    this.observer = new MutationObserver((mutations) => {
      let sawLane = false;
      let sawItem = false;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (
            node.classList?.contains(LANE_WRAPPER_CLASS) ||
            node.classList?.contains(LANE_CLASS) ||
            node.querySelector?.('.' + LANE_CLASS)
          ) {
            sawLane = true;
          }
          if (
            node.classList?.contains(ITEM_CLASS) ||
            node.querySelector?.('.' + ITEM_CLASS)
          ) {
            sawItem = true;
          }
        }
      }
      if (sawLane) this.debouncedInject();
      if (sawItem && this.settings.showLinkedNotePreviews) this.debouncedRefreshPreviews();
    });
    this.observer.observe(document.body, { childList: true, subtree: true });

    this.addCommand({
      id: 'reset-focused-lane-width',
      name: 'Reset width of focused list',
      callback: () => this.resetFocusedLaneWidth(),
    });

    this.addCommand({
      id: 'reset-all-lane-widths',
      name: 'Reset all custom list widths',
      callback: async () => {
        await this.resetAllLaneWidths();
        new Notice('Kanban Resize: cleared saved list widths');
      },
    });

    this.addCommand({
      id: 'toggle-maximize-focused-lane',
      name: 'Toggle maximize on focused list',
      callback: () => this.toggleFocusedLane(),
    });

    this.addCommand({
      id: 'clear-maximized-lane',
      name: 'Clear maximized list',
      callback: () => this.clearMaximized(),
    });

    this.addCommand({
      id: 'toggle-linked-note-previews',
      name: 'Toggle linked-note previews',
      callback: async () => {
        this.settings.showLinkedNotePreviews = !this.settings.showLinkedNotePreviews;
        await this.saveSettings();
        this.refreshPreviewsInMaximized();
      },
    });

    this.addSettingTab(new KanbanResizeSettingTab(this.app, this));

    this.injectAll();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  onunload() {
    if (this.observer) this.observer.disconnect();
    this.clearAllPreviews();
    document.querySelectorAll('.' + MAXIMIZE_BTN_CLASS).forEach((b) => b.remove());
    document.querySelectorAll('.' + RESET_BTN_CLASS).forEach((b) => b.remove());
    document.querySelectorAll('.' + RESIZE_HANDLE_CLASS).forEach((h) => h.remove());
    document.querySelectorAll('.' + LANE_WRAPPER_CLASS).forEach((w) => {
      w.style.width = '';
      w.style.flex = '';
      w.classList.remove(CUSTOM_WIDTH_CLASS);
      w.classList.remove(WRAPPER_HAS_MAXED_CLASS);
    });
    document.querySelectorAll('.' + MAXED_LANE_CLASS).forEach((l) => l.classList.remove(MAXED_LANE_CLASS));
    document
      .querySelectorAll('.' + BOARD_HAS_MAXED_CLASS)
      .forEach((b) => b.classList.remove(BOARD_HAS_MAXED_CLASS));
  }

  injectAll() {
    document.querySelectorAll('.' + LANE_CLASS).forEach((lane) => this.injectHeaderButtons(lane));
    document.querySelectorAll('.' + LANE_WRAPPER_CLASS).forEach((wrapper) => {
      this.injectResizeHandle(wrapper);
      this.applySavedWidth(wrapper);
    });
  }

  injectHeaderButtons(lane) {
    const header = lane.querySelector('.' + HEADER_CLASS);
    if (!header) return;
    const wrapper = lane.closest('.' + LANE_WRAPPER_CLASS);
    const settingsWrap = header.querySelector('.' + SETTINGS_BTN_WRAPPER_CLASS);
    const insertBeforeNode = settingsWrap && settingsWrap.parentNode ? settingsWrap : null;

    if (!header.querySelector('.' + RESET_BTN_CLASS)) {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = RESET_BTN_CLASS + ' clickable-icon';
      resetBtn.setAttribute('aria-label', 'Reset list width to default');
      resetBtn.textContent = ICON_RESET;
      resetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (wrapper) this.resetLaneWidth(wrapper);
      });
      if (insertBeforeNode) {
        insertBeforeNode.parentNode.insertBefore(resetBtn, insertBeforeNode);
      } else {
        header.appendChild(resetBtn);
      }
    }

    if (this.settings.showMaximizeButton && !header.querySelector('.' + MAXIMIZE_BTN_CLASS)) {
      const maxBtn = document.createElement('button');
      maxBtn.type = 'button';
      maxBtn.className = MAXIMIZE_BTN_CLASS + ' clickable-icon';
      maxBtn.setAttribute('aria-label', 'Maximize list');
      maxBtn.textContent = ICON_MAX;
      maxBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.toggleLane(lane);
      });
      if (insertBeforeNode) {
        insertBeforeNode.parentNode.insertBefore(maxBtn, insertBeforeNode);
      } else {
        header.appendChild(maxBtn);
      }
    } else if (!this.settings.showMaximizeButton) {
      const existing = header.querySelector('.' + MAXIMIZE_BTN_CLASS);
      if (existing) existing.remove();
    }
  }

  injectResizeHandle(wrapper) {
    if (wrapper.querySelector(':scope > .' + RESIZE_HANDLE_CLASS)) return;

    const handle = document.createElement('div');
    handle.className = RESIZE_HANDLE_CLASS;
    handle.setAttribute('aria-label', 'Drag to resize list');
    wrapper.appendChild(handle);

    handle.addEventListener('mousedown', (e) => this.beginResize(e, wrapper));
    handle.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.resetLaneWidth(wrapper);
    });
  }

  beginResize(e, wrapper) {
    if (wrapper.classList.contains(WRAPPER_HAS_MAXED_CLASS)) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = wrapper.getBoundingClientRect().width;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev) => {
      const delta = ev.clientX - startX;
      let next = startWidth + delta;
      if (next < MIN_LANE_WIDTH) next = MIN_LANE_WIDTH;
      if (next > MAX_LANE_WIDTH) next = MAX_LANE_WIDTH;
      wrapper.style.flex = '0 0 ' + next + 'px';
      wrapper.style.width = next + 'px';
    };

    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      const finalWidth = Math.round(wrapper.getBoundingClientRect().width);
      const key = this.getLaneKey(wrapper);
      if (key) {
        this.settings.laneWidths[key] = finalWidth;
        await this.saveSettings();
      }
      wrapper.classList.add(CUSTOM_WIDTH_CLASS);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  applySavedWidth(wrapper) {
    if (wrapper.classList.contains(WRAPPER_HAS_MAXED_CLASS)) return;
    const key = this.getLaneKey(wrapper);
    if (!key) return;
    const saved = this.settings.laneWidths[key];
    const shouldHaveClass =
      typeof saved === 'number' && saved >= MIN_LANE_WIDTH && saved <= MAX_LANE_WIDTH;
    if (shouldHaveClass) {
      const targetFlex = '0 0 ' + saved + 'px';
      const targetWidth = saved + 'px';
      if (wrapper.style.flex !== targetFlex) wrapper.style.flex = targetFlex;
      if (wrapper.style.width !== targetWidth) wrapper.style.width = targetWidth;
      if (!wrapper.classList.contains(CUSTOM_WIDTH_CLASS)) {
        wrapper.classList.add(CUSTOM_WIDTH_CLASS);
      }
    } else if (wrapper.classList.contains(CUSTOM_WIDTH_CLASS)) {
      wrapper.classList.remove(CUSTOM_WIDTH_CLASS);
    }
  }

  async resetLaneWidth(wrapper) {
    const key = this.getLaneKey(wrapper);
    if (key && this.settings.laneWidths[key] !== undefined) {
      delete this.settings.laneWidths[key];
      await this.saveSettings();
    }
    wrapper.style.width = '';
    wrapper.style.flex = '';
    wrapper.classList.remove(CUSTOM_WIDTH_CLASS);
  }

  resetFocusedLaneWidth() {
    const active = document.activeElement;
    let wrapper = active && active.closest ? active.closest('.' + LANE_WRAPPER_CLASS) : null;
    if (!wrapper) {
      const board = document.querySelector('.' + BOARD_CLASS);
      wrapper = board ? board.querySelector('.' + LANE_WRAPPER_CLASS + '.' + CUSTOM_WIDTH_CLASS) : null;
    }
    if (wrapper) this.resetLaneWidth(wrapper);
  }

  async resetAllLaneWidths() {
    this.settings.laneWidths = {};
    await this.saveSettings();
    document.querySelectorAll('.' + LANE_WRAPPER_CLASS).forEach((w) => {
      w.style.width = '';
      w.style.flex = '';
      w.classList.remove(CUSTOM_WIDTH_CLASS);
    });
  }

  getLaneKey(wrapper) {
    const lane = wrapper.querySelector('.' + LANE_CLASS);
    if (!lane) return null;
    const titleEl = lane.querySelector('.' + LANE_TITLE_CLASS);
    const title = titleEl ? (titleEl.textContent || '').trim() : '';
    const boardPath = this.getActiveKanbanPath();
    if (!boardPath || !title) return null;
    return boardPath + '::' + title;
  }

  toggleLane(lane) {
    const board = lane.closest('.' + BOARD_CLASS);
    if (!board) return;
    const isMaxed = lane.classList.contains(MAXED_LANE_CLASS);

    this.clearAllPreviews();
    board.querySelectorAll('.' + MAXED_LANE_CLASS).forEach((l) => l.classList.remove(MAXED_LANE_CLASS));
    board
      .querySelectorAll('.' + WRAPPER_HAS_MAXED_CLASS)
      .forEach((w) => w.classList.remove(WRAPPER_HAS_MAXED_CLASS));
    board.querySelectorAll('.' + MAXIMIZE_BTN_CLASS).forEach((b) => (b.textContent = ICON_MAX));

    if (isMaxed) {
      board.classList.remove(BOARD_HAS_MAXED_CLASS);
      board.querySelectorAll('.' + LANE_WRAPPER_CLASS).forEach((w) => this.applySavedWidth(w));
    } else {
      lane.classList.add(MAXED_LANE_CLASS);
      const wrapper = lane.closest('.' + LANE_WRAPPER_CLASS);
      if (wrapper) {
        wrapper.classList.add(WRAPPER_HAS_MAXED_CLASS);
        wrapper.style.width = '';
        wrapper.style.flex = '';
      }
      board.classList.add(BOARD_HAS_MAXED_CLASS);
      const btn = lane.querySelector('.' + MAXIMIZE_BTN_CLASS);
      if (btn) btn.textContent = ICON_MIN;
      if (this.settings.showLinkedNotePreviews) this.renderPreviewsInLane(lane);
    }
  }

  toggleFocusedLane() {
    const active = document.activeElement;
    let lane = active && active.closest ? active.closest('.' + LANE_CLASS) : null;
    if (!lane) {
      const board = document.querySelector('.' + BOARD_CLASS);
      lane = board ? board.querySelector('.' + LANE_CLASS) : null;
    }
    if (lane) this.toggleLane(lane);
  }

  clearMaximized() {
    this.clearAllPreviews();
    document.querySelectorAll('.' + MAXED_LANE_CLASS).forEach((l) => l.classList.remove(MAXED_LANE_CLASS));
    document
      .querySelectorAll('.' + WRAPPER_HAS_MAXED_CLASS)
      .forEach((w) => w.classList.remove(WRAPPER_HAS_MAXED_CLASS));
    document
      .querySelectorAll('.' + BOARD_HAS_MAXED_CLASS)
      .forEach((b) => b.classList.remove(BOARD_HAS_MAXED_CLASS));
    document.querySelectorAll('.' + MAXIMIZE_BTN_CLASS).forEach((b) => (b.textContent = ICON_MAX));
    document.querySelectorAll('.' + LANE_WRAPPER_CLASS).forEach((w) => this.applySavedWidth(w));
  }

  refreshPreviewsInMaximized() {
    const maxedLane = document.querySelector('.' + MAXED_LANE_CLASS);
    if (!maxedLane) return;
    this.clearAllPreviews();
    if (this.settings.showLinkedNotePreviews) this.renderPreviewsInLane(maxedLane);
  }

  renderPreviewsInLane(lane) {
    if (!this.settings.showLinkedNotePreviews) return;
    const items = lane.querySelectorAll('.' + ITEM_CLASS);
    const sourcePath = this.getActiveKanbanPath();
    items.forEach((item) => this.renderPreviewsForItem(item, sourcePath));
  }

  renderPreviewsForItem(item, sourcePath) {
    if (item.querySelector(':scope > .' + PREVIEW_CLASS)) return;

    const links = item.querySelectorAll('a.internal-link');
    const seenHrefs = new Set();
    const targets = [];
    links.forEach((a) => {
      const href = a.getAttribute('data-href') || a.getAttribute('href');
      if (!href) return;
      const clean = href.split('#')[0].split('|')[0];
      if (!clean) return;
      if (seenHrefs.has(clean)) return;
      seenHrefs.add(clean);
      targets.push(clean);
    });

    if (!targets.length) return;

    targets.forEach((linkpath) => {
      const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath || '');
      if (!file || !(file instanceof TFile)) return;
      if (file.extension !== 'md') return;

      const container = document.createElement('div');
      container.className = PREVIEW_CLASS;
      container.style.maxHeight = this.settings.previewMaxHeightPx + 'px';

      const title = document.createElement('div');
      title.className = 'kanban-resize-preview-title';
      title.textContent = file.basename;
      container.appendChild(title);

      const body = document.createElement('div');
      body.className = 'kanban-resize-preview-body';
      container.appendChild(body);

      item.appendChild(container);

      const component = new Component();
      component.load();
      this.previewComponents.add(component);

      this.app.vault
        .cachedRead(file)
        .then((content) => {
          const trimmed = trimToPreview(content, this.settings.previewMaxChars);
          return MarkdownRenderer.render(this.app, trimmed, body, file.path, component);
        })
        .catch((err) => {
          console.error('[kanban-resize] preview render failed', err);
          body.innerHTML = '';
          const errEl = document.createElement('div');
          errEl.className = 'kanban-resize-preview-error';
          errEl.textContent = 'Preview unavailable';
          body.appendChild(errEl);
        });
    });
  }

  clearAllPreviews() {
    document.querySelectorAll('.' + PREVIEW_CLASS).forEach((el) => el.remove());
    this.previewComponents.forEach((c) => {
      try {
        c.unload();
      } catch (e) {}
    });
    this.previewComponents.clear();
  }

  getActiveKanbanPath() {
    const file = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
    return file ? file.path : '';
  }
};

class KanbanResizeSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'Kanban Resize' });

    containerEl.createEl('p', {
      text: 'Drag the right edge of any list to resize. Widths persist per list. A reset icon appears in the list header once you have a custom width.',
      cls: 'setting-item-description',
    });

    new Setting(containerEl)
      .setName('Show maximize button')
      .setDesc('Adds a ⛶ button to each list header that expands the list to the full board width.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showMaximizeButton).onChange(async (value) => {
          this.plugin.settings.showMaximizeButton = value;
          await this.plugin.saveSettings();
          this.plugin.injectAll();
        })
      );

    new Setting(containerEl)
      .setName('Show linked-note previews')
      .setDesc(
        'When a list is maximized, render an inline preview of any note linked from each task card. Off by default.'
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showLinkedNotePreviews).onChange(async (value) => {
          this.plugin.settings.showLinkedNotePreviews = value;
          await this.plugin.saveSettings();
          this.plugin.refreshPreviewsInMaximized();
        })
      );

    new Setting(containerEl)
      .setName('Preview character limit')
      .setDesc('Max characters of the linked note to render in each preview.')
      .addText((text) =>
        text
          .setPlaceholder('4000')
          .setValue(String(this.plugin.settings.previewMaxChars))
          .onChange(async (value) => {
            const n = parseInt(value, 10);
            if (!isNaN(n) && n > 0) {
              this.plugin.settings.previewMaxChars = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName('Preview max height (px)')
      .setDesc('Vertical cap on each preview block; content scrolls beyond this height.')
      .addText((text) =>
        text
          .setPlaceholder('400')
          .setValue(String(this.plugin.settings.previewMaxHeightPx))
          .onChange(async (value) => {
            const n = parseInt(value, 10);
            if (!isNaN(n) && n > 0) {
              this.plugin.settings.previewMaxHeightPx = n;
              await this.plugin.saveSettings();
            }
          })
      );

    containerEl.createEl('h3', { text: 'List widths' });
    const savedCount = Object.keys(this.plugin.settings.laneWidths || {}).length;
    new Setting(containerEl)
      .setName('Custom list widths')
      .setDesc(
        savedCount
          ? savedCount + ' custom widths saved. Reset per-list via the ↺ icon in the header, or clear all here.'
          : 'None saved. Drag right edge of a list to resize.'
      )
      .addButton((btn) =>
        btn
          .setButtonText('Reset all')
          .setWarning()
          .onClick(async () => {
            await this.plugin.resetAllLaneWidths();
            this.display();
          })
      );
  }
}

function trimToPreview(content, maxChars) {
  const stripped = content.replace(/^---\n[\s\S]*?\n---\n/, '');
  if (stripped.length <= maxChars) return stripped;
  return stripped.slice(0, maxChars) + '\n\n_…truncated_';
}

function debounce(fn, ms) {
  let t = null;
  return function (...args) {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn.apply(this, args);
    }, ms);
  };
}
