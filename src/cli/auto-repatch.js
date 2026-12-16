'use strict';

const asar = require('@electron/asar');
const { execFileSync } = require('child_process');
const path = require('path');
const { HOOK_MARKER, ROOT_DIR, resolveAppPath, getAsarPath } = require('./common');

function main() {
  const appPath = resolveAppPath();
  if (!appPath) return;

  const asarPath = getAsarPath(appPath);
  try {
    const mainJs = asar.extractFile(asarPath, 'dist/main.js').toString('utf8');
    if (mainJs.includes(HOOK_MARKER)) {
      return;
    }
  } catch {
    return;
  }

  console.log('[antigravity-zh] 检测到客户端已更新，正在自动重新挂载汉化 Loader...');
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'src/cli/patch.js')], {
    stdio: 'inherit'
  });
}

main();
