'use strict';

const fs = require('fs');
const path = require('path');
const asar = require('@electron/asar');
const { ROOT_DIR, readJson, resolveAppPath, getAsarPath } = require('./common');

const VERSIONS_DIR = path.join(ROOT_DIR, 'dict/versions');
const BASE_UI_PATH = path.join(ROOT_DIR, 'dict/ui.json');
const BASE_MENU_PATH = path.join(ROOT_DIR, 'dict/menu.json');
const MISSING_PATH = path.join(ROOT_DIR, 'dict/missing.json');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version' && argv[i + 1]) {
      args.version = argv[++i];
    } else if (a === '--from' && argv[i + 1]) {
      args.from = argv[++i];
    } else if (a === '--app' && argv[i + 1]) {
      args.app = argv[++i];
    } else if (a === '--snapshot') {
      args.snapshot = true;
    }
  }
  return args;
}

function getAppVersion(appPath) {
  if (!appPath) return null;
  try {
    const asarPath = getAsarPath(appPath);
    const pkg = JSON.parse(asar.extractFile(asarPath, 'package.json').toString('utf8'));
    return pkg.version || null;
  } catch {
    return null;
  }
}

function listArchivedVersions() {
  if (!fs.existsSync(VERSIONS_DIR)) return [];
  return fs
    .readdirSync(VERSIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

function diffExactMaps(oldMap, newMap) {
  const oldKeys = Object.keys(oldMap || {});
  const newKeys = Object.keys(newMap || {});
  const oldSet = new Set(oldKeys);
  const newSet = new Set(newKeys);

  const added = newKeys.filter((k) => !oldSet.has(k));
  const removed = oldKeys.filter((k) => !newSet.has(k));
  const changed = newKeys.filter((k) => oldSet.has(k) && oldMap[k] !== newMap[k]);
  return { added, removed, changed };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const appPath = args.app || resolveAppPath();
  const detectedVersion = getAppVersion(appPath);
  const baseUi = readJson(BASE_UI_PATH, { meta: {}, exact: {}, regex: [] });
  const baseMenu = readJson(BASE_MENU_PATH, { meta: {}, exact: {} });

  const targetVersion = args.version || detectedVersion || (baseUi.meta && baseUi.meta.appVersion);
  if (!targetVersion) {
    console.error('[antigravity-zh] 无法确定目标版本号，请使用 --version <版本号> 指定。');
    process.exit(1);
  }

  const archived = listArchivedVersions();
  const fromVersion = args.from || archived.filter((v) => v !== targetVersion).pop() || null;

  console.log('=== Antigravity 词库版本同步与 Diff ===');
  console.log('检测到的客户端版本:', detectedVersion || '未知');
  console.log('目标词库版本:', targetVersion);
  console.log('已归档版本:', archived.length ? archived.join(', ') : '无');

  const targetDir = path.join(VERSIONS_DIR, targetVersion);
  const targetUiPath = path.join(targetDir, 'ui.json');
  const targetMenuPath = path.join(targetDir, 'menu.json');

  // If --snapshot or target version doesn't exist yet, create/update snapshot from current base dict
  if (args.snapshot || !fs.existsSync(targetUiPath)) {
    fs.mkdirSync(targetDir, { recursive: true });
    const now = new Date().toISOString();
    const uiOut = {
      meta: { appVersion: targetVersion, updatedAt: now },
      exact: baseUi.exact || {},
      regex: baseUi.regex || []
    };
    const menuOut = {
      meta: { appVersion: targetVersion, updatedAt: now },
      exact: baseMenu.exact || {}
    };
    fs.writeFileSync(targetUiPath, JSON.stringify(uiOut, null, 2) + '\n', 'utf8');
    fs.writeFileSync(targetMenuPath, JSON.stringify(menuOut, null, 2) + '\n', 'utf8');

    // Also stamp base dict meta
    baseUi.meta = { appVersion: targetVersion, updatedAt: now };
    baseMenu.meta = { appVersion: targetVersion, updatedAt: now };
    fs.writeFileSync(BASE_UI_PATH, JSON.stringify(baseUi, null, 2) + '\n', 'utf8');
    fs.writeFileSync(BASE_MENU_PATH, JSON.stringify(baseMenu, null, 2) + '\n', 'utf8');

    console.log(`[antigravity-zh] 已保存 v${targetVersion} 词库快照到 dict/versions/${targetVersion}/`);
  }

  // Compare diff against --from version (or existing snapshot vs current base)
  if (fromVersion && fs.existsSync(path.join(VERSIONS_DIR, fromVersion, 'ui.json'))) {
    const prevUi = readJson(path.join(VERSIONS_DIR, fromVersion, 'ui.json'), { exact: {} });
    const currUi = readJson(targetUiPath, baseUi);
    const uiDiff = diffExactMaps(prevUi.exact, currUi.exact);
    console.log(`\n[Diff] v${fromVersion} -> v${targetVersion} (UI 词库):`);
    console.log(`  + 新增词条: ${uiDiff.added.length}`);
    console.log(`  ~ 修改词条: ${uiDiff.changed.length}`);
    console.log(`  - 移除词条: ${uiDiff.removed.length}`);
  }

  const missing = readJson(MISSING_PATH, []);
  if (Array.isArray(missing) && missing.length > 0) {
    const verMissingPath = path.join(targetDir, 'missing.json');
    fs.writeFileSync(verMissingPath, JSON.stringify(missing, null, 2) + '\n', 'utf8');
    console.log(`\n[Missing] 当前待翻译词条 (${missing.length} 条) 已同步到 dict/versions/${targetVersion}/missing.json`);
  }
}

main();
