'use strict';

const fs = require('fs');
const path = require('path');
const {
  CONFIG_PATH,
  BACKUP_DIR,
  readJson,
  resolveAppPath,
  getAsarPath,
  adhocCodesign
} = require('./common');

function main() {
  const cfg = readJson(CONFIG_PATH, {});
  const appPath = resolveAppPath();
  if (!appPath) {
    console.error('[antigravity-zh] 未找到 Antigravity.app。');
    process.exit(1);
  }

  const backupAsar = path.join(BACKUP_DIR, 'app.asar.orig');
  if (!fs.existsSync(backupAsar)) {
    console.error('[antigravity-zh] 未找到备份文件 backups/app.asar.orig，无法还原。');
    process.exit(1);
  }

  const asarPath = getAsarPath(appPath);
  fs.copyFileSync(backupAsar, asarPath);
  console.log('[antigravity-zh] 已恢复原版 app.asar。');

  if (cfg.codesign !== false) {
    console.log('[antigravity-zh] 正在重新签名...');
    adhocCodesign(appPath);
  }

  console.log('[antigravity-zh] 还原完成！请重启 Antigravity 客户端。');
}

main();
