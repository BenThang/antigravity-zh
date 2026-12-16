'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '../..');
const CONFIG_PATH = path.join(ROOT_DIR, 'config.json');
const BACKUP_DIR = path.join(ROOT_DIR, 'backups');
const HOOK_MARKER = '/* __ANTIGRAVITY_ZH_HOOK__ */';

function readJson(filePath, fallback = {}) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function detectRunningAppPath() {
  try {
    const out = execSync('ps -eo comm', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split('\n')) {
      const idx = line.indexOf('/Antigravity.app/Contents/MacOS/Antigravity');
      if (idx !== -1) {
        return line.slice(0, idx + '/Antigravity.app'.length);
      }
    }
  } catch {
    // Ignore ps failure
  }
  return null;
}

function resolveAppPath() {
  const cfg = readJson(CONFIG_PATH, {});
  const candidates = [];
  if (cfg.appPath && typeof cfg.appPath === 'string') {
    candidates.push(cfg.appPath.trim());
  }
  if (cfg.autoDetectApp !== false) {
    const running = detectRunningAppPath();
    if (running) candidates.push(running);
    candidates.push('/Applications/Antigravity.app');
    if (process.env.HOME) {
      candidates.push(path.join(process.env.HOME, 'Applications/Antigravity.app'));
    }
  }
  for (const p of candidates) {
    if (p && fs.existsSync(path.join(p, 'Contents/Resources/app.asar'))) {
      return p;
    }
  }
  return null;
}

function getAsarPath(appPath) {
  return path.join(appPath, 'Contents/Resources/app.asar');
}

function adhocCodesign(appPath) {
  execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'inherit' });
}

module.exports = {
  ROOT_DIR,
  CONFIG_PATH,
  BACKUP_DIR,
  HOOK_MARKER,
  readJson,
  resolveAppPath,
  getAsarPath,
  adhocCodesign
};
