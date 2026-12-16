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

function getAsarPath(appPath) {
  if (!appPath) return '';
  if (appPath.endsWith('.app')) {
    return path.join(appPath, 'Contents', 'Resources', 'app.asar');
  }
  const baseDir = appPath.toLowerCase().endsWith('.exe') ? path.dirname(appPath) : appPath;
  const winAsar = path.join(baseDir, 'resources', 'app.asar');
  if (fs.existsSync(winAsar)) return winAsar;
  const macAsar = path.join(baseDir, 'Contents', 'Resources', 'app.asar');
  if (fs.existsSync(macAsar)) return macAsar;
  return process.platform === 'win32' ? winAsar : macAsar;
}

function detectRunningAppPath() {
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        'powershell -NoProfile -Command "(Get-Process -Name \'Antigravity\' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path)"',
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      ).trim();
      if (out) {
        return path.dirname(out);
      }
      return null;
    }

    const out = execSync('ps -eo comm', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split('\n')) {
      const idx = line.indexOf('/Antigravity.app/Contents/MacOS/Antigravity');
      if (idx !== -1) {
        return line.slice(0, idx + '/Antigravity.app'.length);
      }
    }
  } catch {
    // Ignore process inspection failure
  }
  return null;
}

function collectWindowsCandidates() {
  const dirs = [];
  const localAppData = process.env.LOCALAPPDATA;
  const programFiles = process.env.ProgramFiles;
  const programFilesX86 = process.env['ProgramFiles(x86)'];

  if (localAppData) {
    dirs.push(path.join(localAppData, 'Programs', 'Antigravity'));
    dirs.push(path.join(localAppData, 'Programs', 'antigravity'));
    dirs.push(path.join(localAppData, 'Antigravity'));
  }
  if (programFiles) {
    dirs.push(path.join(programFiles, 'Antigravity'));
  }
  if (programFilesX86) {
    dirs.push(path.join(programFilesX86, 'Antigravity'));
  }
  return dirs;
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
    if (process.platform === 'win32') {
      candidates.push(...collectWindowsCandidates());
    } else {
      candidates.push('/Applications/Antigravity.app');
      if (process.env.HOME) {
        candidates.push(path.join(process.env.HOME, 'Applications', 'Antigravity.app'));
      }
    }
  }
  for (const p of candidates) {
    if (p && fs.existsSync(getAsarPath(p))) {
      return p;
    }
  }
  return null;
}

function adhocCodesign(appPath) {
  if (process.platform !== 'darwin') {
    return;
  }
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
