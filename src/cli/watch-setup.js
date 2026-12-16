'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { ROOT_DIR, resolveAppPath, getAsarPath } = require('./common');

const LABEL = 'com.antigravity.zh.watcher';
const PLIST_PATH = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
const LOG_PATH = path.join(ROOT_DIR, 'watcher.log');
const WIN_TASK_NAME = 'AntigravityZhAutoRepatch';
const WIN_VBS_PATH = path.join(ROOT_DIR, 'src/cli/win-auto-repatch.vbs');

function installMac() {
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

function uninstallMac() {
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

function installWin() {
  const autoRepatch = path.join(ROOT_DIR, 'src/cli/auto-repatch.js');
  const vbs = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.Run """${process.execPath}"" ""${autoRepatch}""", 0, False`
  ].join('\r\n') + '\r\n';
  fs.writeFileSync(WIN_VBS_PATH, vbs, 'utf8');

  execSync(
    `schtasks /Create /TN "${WIN_TASK_NAME}" /TR "wscript.exe \\"${WIN_VBS_PATH}\\"" /SC MINUTE /MO 10 /F`,
    { stdio: 'inherit' }
  );
  console.log('[antigravity-zh] 已安装 Windows 定时更新检查任务:', WIN_TASK_NAME);
}

function uninstallWin() {
  try {
    execSync(`schtasks /Delete /TN "${WIN_TASK_NAME}" /F`, { stdio: 'inherit' });
  } catch {
    // Ignore if task doesn't exist
  }
  if (fs.existsSync(WIN_VBS_PATH)) {
    fs.unlinkSync(WIN_VBS_PATH);
  }
  console.log('[antigravity-zh] 已卸载 Windows 定时更新检查任务。');
}

const cmd = process.argv[2];
if (cmd === 'install') {
  if (process.platform === 'win32') installWin();
  else installMac();
} else if (cmd === 'uninstall') {
  if (process.platform === 'win32') uninstallWin();
  else uninstallMac();
} else {
  console.log('用法: node src/cli/watch-setup.js <install|uninstall>');
  process.exit(1);
}
