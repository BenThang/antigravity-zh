'use strict';

const fs = require('fs');
const path = require('path');
const asar = require('@electron/asar');
const {
  ROOT_DIR,
  BACKUP_DIR,
  HOOK_MARKER,
  readJson,
  resolveAppPath,
  getAsarPath
} = require('./common');

function main() {
  const appPath = resolveAppPath();
  console.log('=== Antigravity 汉化状态 ===');
  console.log('项目目录:', ROOT_DIR);
  console.log('目标应用:', appPath || '未检测到');

  let appVersion = null;
  if (appPath) {
    const asarPath = getAsarPath(appPath);
    try {
      const mainJs = asar.extractFile(asarPath, 'dist/main.js').toString('utf8');
      const pkg = JSON.parse(asar.extractFile(asarPath, 'package.json').toString('utf8'));
      appVersion = pkg.version || 'unknown';
      console.log('当前客户端版本:', appVersion);
      console.log('补丁状态:', mainJs.includes(HOOK_MARKER) ? '已注入 (Patched)' : '未注入 (Original)');
    } catch (err) {
      console.log('读取 app.asar 失败:', err.message);
    }
  }

  const uiDict = readJson(path.join(ROOT_DIR, 'dict/ui.json'), { meta: {}, exact: {}, regex: [] });
  const menuDict = readJson(path.join(ROOT_DIR, 'dict/menu.json'), { meta: {}, exact: {} });
  const missing = readJson(path.join(ROOT_DIR, 'dict/missing.json'), []);
  const meta = readJson(path.join(BACKUP_DIR, 'meta.json'), null);

  const versionsDir = path.join(ROOT_DIR, 'dict/versions');
  const archived = fs.existsSync(versionsDir)
    ? fs.readdirSync(versionsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    : [];
  const hasExactVersion = appVersion && archived.includes(appVersion);

  console.log('词库对应版本:', (uiDict.meta && uiDict.meta.appVersion) || '未标记', hasExactVersion ? `(已命中专属版本 v${appVersion})` : '(使用基础词库)');
  console.log('已归档版本词库:', archived.length ? archived.join(', ') : '无');
  console.log('UI 词条数:', Object.keys(uiDict.exact || {}).length, '精确 +', (uiDict.regex || []).length, '正则');
  console.log('菜单词条数:', Object.keys(menuDict.exact || {}).length);
  console.log('已采集未翻译词条:', Array.isArray(missing) ? missing.length : 0);
  console.log('原版备份:', meta ? `v${meta.version} (${meta.backedUpAt})` : '无');
}

main();
