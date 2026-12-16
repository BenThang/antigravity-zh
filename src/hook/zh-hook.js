'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const CONFIG_PATH = path.join(ROOT_DIR, 'config.json');
const BASE_UI_DICT_PATH = path.join(ROOT_DIR, 'dict/ui.json');
const BASE_MENU_DICT_PATH = path.join(ROOT_DIR, 'dict/menu.json');
const VERSIONS_DIR = path.join(ROOT_DIR, 'dict/versions');
const MISSING_PATH = path.join(ROOT_DIR, 'dict/missing.json');
const INJECTOR_PATH = path.join(ROOT_DIR, 'src/renderer/injector.js');

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function getVersionDictPaths(version) {
  if (!version) return null;
  const dir = path.join(VERSIONS_DIR, String(version));
  if (!fs.existsSync(dir)) return null;
  return {
    ui: path.join(dir, 'ui.json'),
    menu: path.join(dir, 'menu.json')
  };
}

function loadMergedUiDict(version) {
  const base = readJsonSafe(BASE_UI_DICT_PATH, { exact: {}, regex: [] });
  const verPaths = getVersionDictPaths(version);
  if (!verPaths || !fs.existsSync(verPaths.ui)) {
    return base;
  }
  const ver = readJsonSafe(verPaths.ui, { exact: {}, regex: [] });
  return {
    meta: ver.meta || base.meta,
    exact: { ...(base.exact || {}), ...(ver.exact || {}) },
    regex: [...(ver.regex || []), ...(base.regex || [])]
  };
}

function loadMergedMenuDict(version) {
  const uiBase = readJsonSafe(BASE_UI_DICT_PATH, { exact: {} });
  const base = readJsonSafe(BASE_MENU_DICT_PATH, { exact: {} });
  const verPaths = getVersionDictPaths(version);
  const verUi = verPaths && fs.existsSync(verPaths.ui) ? readJsonSafe(verPaths.ui, { exact: {} }) : {};
  const verMenu = verPaths && fs.existsSync(verPaths.menu) ? readJsonSafe(verPaths.menu, { exact: {} }) : {};
  return {
    meta: verMenu.meta || base.meta,
    exact: {
      ...(uiBase.exact || {}),
      ...(verUi.exact || {}),
      ...(base.exact || {}),
      ...(verMenu.exact || {})
    }
  };
}

function isHubUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('devtools://')) return false;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url);
}

const ROLE_DEFAULT_LABELS = {
  appmenu: 'Antigravity',
  filemenu: 'File',
  editmenu: 'Edit',
  viewmenu: 'View',
  windowmenu: 'Window',
  help: 'Help',
  about: 'About Antigravity',
  services: 'Services',
  hide: 'Hide Antigravity',
  hideothers: 'Hide Others',
  unhide: 'Show All',
  quit: 'Quit Antigravity',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  pasteandmatchstyle: 'Paste and Match Style',
  delete: 'Delete',
  selectall: 'Select All',
  reload: 'Reload',
  forcereload: 'Force Reload',
  toggledevtools: 'Toggle Developer Tools',
  resetzoom: 'Actual Size',
  zoomin: 'Zoom In',
  zoomout: 'Zoom Out',
  togglefullscreen: 'Toggle Full Screen',
  minimize: 'Minimize',
  zoom: 'Zoom',
  front: 'Bring All to Front',
  close: 'Close Window'
};

function translateMenuLabel(rawLabel, role, exact) {
  const roleKey = typeof role === 'string' ? role.toLowerCase() : '';
  const candidate = rawLabel || ROLE_DEFAULT_LABELS[roleKey] || '';
  if (!candidate) return rawLabel;
  const clean = candidate.replace(/&/g, '');
  if (exact[candidate]) return exact[candidate];
  if (exact[clean]) return exact[clean];
  return rawLabel;
}

function translateMenuTemplate(template, menuDict) {
  if (!Array.isArray(template)) return template;
  const exact = (menuDict && menuDict.exact) || {};
  return template.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy = { ...item };
    const translated = translateMenuLabel(copy.label, copy.role, exact);
    if (translated) {
      copy.label = translated;
    }
    if (typeof copy.toolTip === 'string' && exact[copy.toolTip]) {
      copy.toolTip = exact[copy.toolTip];
    }
    if (Array.isArray(copy.submenu)) {
      copy.submenu = translateMenuTemplate(copy.submenu, menuDict);
    }
    return copy;
  });
}

function cloneAndTranslateMenuItems(items, menuDict) {
  if (!Array.isArray(items)) return [];
  const exact = (menuDict && menuDict.exact) || {};
  return items.map((item) => {
    const out = {};
    if (item.type) out.type = item.type;
    if (item.id) out.id = item.id;
    if (item.role) out.role = item.role;
    if (item.accelerator) out.accelerator = item.accelerator;
    if (typeof item.enabled === 'boolean') out.enabled = item.enabled;
    if (typeof item.visible === 'boolean') out.visible = item.visible;
    if (typeof item.checked === 'boolean') out.checked = item.checked;
    if (item.sublabel) out.sublabel = item.sublabel;
    if (item.toolTip) {
      out.toolTip = exact[item.toolTip] || item.toolTip;
    }
    if (typeof item.click === 'function') {
      out.click = item.click;
    }

    const translated = translateMenuLabel(item.label, item.role, exact);
    if (translated) {
      out.label = translated;
    }

    if (item.submenu && Array.isArray(item.submenu.items)) {
      out.submenu = cloneAndTranslateMenuItems(item.submenu.items, menuDict);
    }
    return out;
  });
}

function appendMissingStrings(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  const existing = readJsonSafe(MISSING_PATH, []);
  const set = new Set(Array.isArray(existing) ? existing : []);
  let changed = false;
  for (const s of items) {
    if (typeof s === 'string' && s.trim() && !set.has(s)) {
      set.add(s);
      changed = true;
    }
  }
  if (changed) {
    try {
      fs.writeFileSync(MISSING_PATH, JSON.stringify(Array.from(set).sort(), null, 2) + '\n', 'utf8');
    } catch {
      // Ignore write failures
    }
  }
}

function installHook() {
  if (global.__AGY_ZH_HOOK_INSTALLED__) return;
  global.__AGY_ZH_HOOK_INSTALLED__ = true;

  const electron = require('electron');
  const { app, Menu } = electron;

  const getAppVersion = () => {
    try {
      return typeof app.getVersion === 'function' ? app.getVersion() : '';
    } catch {
      return '';
    }
  };

  // 1. Hook Menu.buildFromTemplate & Menu.setApplicationMenu
  if (Menu) {
    const origBuild = typeof Menu.buildFromTemplate === 'function'
      ? Menu.buildFromTemplate.bind(Menu)
      : null;
    const origSetAppMenu = typeof Menu.setApplicationMenu === 'function'
      ? Menu.setApplicationMenu.bind(Menu)
      : null;

    if (origBuild) {
      Menu.buildFromTemplate = function patchedBuildFromTemplate(template) {
        const menuDict = loadMergedMenuDict(getAppVersion());
        return origBuild(translateMenuTemplate(template, menuDict));
      };
    }

    if (origSetAppMenu && origBuild) {
      Menu.setApplicationMenu = function patchedSetApplicationMenu(menu) {
        if (!menu || !Array.isArray(menu.items)) {
          return origSetAppMenu(menu);
        }
        try {
          const menuDict = loadMergedMenuDict(getAppVersion());
          const translatedTemplate = cloneAndTranslateMenuItems(menu.items, menuDict);
          const localizedMenu = origBuild(translatedTemplate);
          return origSetAppMenu(localizedMenu);
        } catch (err) {
          console.error('[antigravity-zh] menu translate error:', err);
          return origSetAppMenu(menu);
        }
      };
    }
  }

  // 2. Hook WebContents dom-ready for Hub UI
  app.on('web-contents-created', (_event, wc) => {
    wc.on('console-message', (_ev, _level, message) => {
      if (typeof message === 'string' && message.startsWith('__AGY_ZH_MISSING__')) {
        try {
          const batch = JSON.parse(message.slice('__AGY_ZH_MISSING__'.length));
          appendMissingStrings(batch);
        } catch {
          // Ignore malformed payload
        }
      }
    });

    const injectIntoHub = () => {
      try {
        if (wc.isDestroyed()) return;
        const url = wc.getURL();
        if (!isHubUrl(url)) return;

        const cfg = readJsonSafe(CONFIG_PATH, {});
        const dict = loadMergedUiDict(getAppVersion());
        const injectorSrc = fs.readFileSync(INJECTOR_PATH, 'utf8');
        const payload = JSON.stringify({
          dict,
          collectMissing: Boolean(cfg.collectMissing),
          debug: Boolean(cfg.debug)
        });

        wc.executeJavaScript(`(${injectorSrc})(${payload});`, true).catch(() => {});
      } catch (err) {
        console.error('[antigravity-zh] inject error:', err);
      }
    };

    wc.on('dom-ready', injectIntoHub);
  });
}

installHook();
