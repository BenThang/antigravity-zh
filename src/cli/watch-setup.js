'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { ROOT_DIR, resolveAppPath, getAsarPath } = require('./common');

const LABEL = 'com.antigravity.zh.watcher';
const PLIST_PATH = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
const LOG_PATH = path.join(ROOT_DIR, 'watcher.log');

function install() {
  const appPath = resolveAppPath();
  if (!appPath) {
    console.error('[antigravity-zh] 未找到 Antigravity.app，无法安装自动监听。');
    process.exit(1);
  }
  const asarPath = getAsarPath(appPath);
  const autoRepatch = path.join(ROOT_DIR, 'src/cli/auto-repatch.js');

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${autoRepatch}</string>
  </array>
  <key>WatchPaths</key>
  <array>
    <string>${asarPath}</string>
  </array>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${LOG_PATH}</string>
  <key>StandardErrorPath</key>
  <string>${LOG_PATH}</string>
</dict>
</plist>
`;

  fs.mkdirSync(path.dirname(PLIST_PATH), { recursive: true });
  fs.writeFileSync(PLIST_PATH, plist, 'utf8');

  try {
    execSync(`launchctl unload "${PLIST_PATH}" 2>/dev/null || true`);
  } catch {
    // Ignore if not loaded
  }
  execSync(`launchctl load "${PLIST_PATH}"`, { stdio: 'inherit' });
  console.log('[antigravity-zh] 已安装更新自动监听 (launchd):', PLIST_PATH);
  console.log('[antigravity-zh] 监听目标:', asarPath);
}

function uninstall() {
  if (fs.existsSync(PLIST_PATH)) {
    try {
      execSync(`launchctl unload "${PLIST_PATH}"`, { stdio: 'inherit' });
    } catch {
      // Ignore
    }
    fs.unlinkSync(PLIST_PATH);
    console.log('[antigravity-zh] 已卸载自动监听。');
  } else {
    console.log('[antigravity-zh] 未安装自动监听。');
  }
}

const cmd = process.argv[2];
if (cmd === 'install') {
  install();
} else if (cmd === 'uninstall') {
  uninstall();
} else {
  console.log('用法: node src/cli/watch-setup.js <install|uninstall>');
  process.exit(1);
}
