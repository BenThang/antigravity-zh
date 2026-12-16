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
  try {
    fs.copyFileSync(backupAsar, asarPath);
  } catch (err) {
    if (err && (err.code === 'EBUSY' || err.code === 'EPERM') && process.platform === 'win32') {
      console.error('[antigravity-zh] 文件被占用，请先完全退出 Antigravity 客户端后再还原。');
      process.exit(1);
    }
    throw err;
  }
  console.log('[antigravity-zh] 已恢复原版 app.asar。');

  if (cfg.codesign !== false && process.platform === 'darwin') {
    console.log('[antigravity-zh] 正在重新签名...');
    adhocCodesign(appPath);
  }

  console.log('[antigravity-zh] 还原完成！请重启 Antigravity 客户端。');
}

main();
