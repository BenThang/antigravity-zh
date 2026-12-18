'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { execFileSync, execSync, spawn, spawnSync } = require('child_process');
const { ROOT_DIR, CONFIG_PATH, readJson, resolveAppPath, getAsarPath } = require('./common');

const EXPECTED_IDENTIFIER = 'com.google.antigravity';
const EXPECTED_TEAM_ID = 'EQHXZ8M8AV';
const EXPECTED_AUTHORITY = `Developer ID Application: Google LLC (${EXPECTED_TEAM_ID})`;
const DEFAULT_CACHE_DIR_NAME = 'com.google.antigravity';

function isExecutable(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function parseSemver(verStr) {
  const clean = String(verStr || '').replace(/^v/i, '').split('-')[0];
  return clean.split('.').map((n) => parseInt(n, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

function findNodeBinary(preferred) {
  const cfg = readJson(CONFIG_PATH, {});
  const directCandidates = [
    preferred,
    cfg.nodePath,
    !process.versions.electron ? process.execPath : null
  ];
  for (const c of directCandidates) {
    if (isExecutable(c)) return c;
  }

  try {
    const found = execSync('which node', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim().split('\n')[0];
    if (isExecutable(found)) return found;
  } catch {
    // Ignore PATH lookup failure
  }

  const nvmVersionsDir = path.join(os.homedir(), '.nvm', 'versions', 'node');
  if (fs.existsSync(nvmVersionsDir)) {
    try {
      const dirs = fs.readdirSync(nvmVersionsDir)
        .filter((d) => isExecutable(path.join(nvmVersionsDir, d, 'bin', 'node')))
        .sort((a, b) => compareVersions(b, a));
      if (dirs.length > 0) {
        return path.join(nvmVersionsDir, dirs[0], 'bin', 'node');
      }
    } catch {
      // Ignore nvm scan error
    }
  }

  const wellKnown = [
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    path.join(os.homedir(), '.volta', 'bin', 'node'),
    path.join(os.homedir(), '.asdf', 'shims', 'node')
  ];
  for (const c of wellKnown) {
    if (isExecutable(c)) return c;
  }

  return null;
}

function readAppUpdateConfig(appPath) {
  const ymlPath = path.join(appPath, 'Contents', 'Resources', 'app-update.yml');
  if (!fs.existsSync(ymlPath)) {
    throw new Error(`未找到更新配置文件: ${ymlPath}`);
  }
  const content = fs.readFileSync(ymlPath, 'utf8');
  const urlMatch = content.match(/^url:\s*['"]?([^\s'"]+)['"]?\s*$/m);
  const cacheMatch = content.match(/^updaterCacheDirName:\s*['"]?([^\s'"]+)['"]?\s*$/m);
  if (!urlMatch) {
    throw new Error('无法从 app-update.yml 中解析 url 字段');
  }
  const url = urlMatch[1].endsWith('/') ? urlMatch[1] : `${urlMatch[1]}/`;
  const updaterCacheDirName = cacheMatch ? cacheMatch[1] : DEFAULT_CACHE_DIR_NAME;
  return { url, updaterCacheDirName };
}

function getCurrentVersion(appPath) {
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  try {
    const out = execFileSync(
      'plutil',
      ['-extract', 'CFBundleShortVersionString', 'raw', plistPath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    if (out) return out;
  } catch {
    // Fallback to reading package.json from app.asar
  }

  const asar = require('@electron/asar');
  const asarPath = getAsarPath(appPath);
  const pkg = JSON.parse(asar.extractFile(asarPath, 'package.json').toString('utf8'));
  if (!pkg.version) {
    throw new Error('无法读取当前应用版本号');
  }
  return String(pkg.version);
}

function httpGetFollowRedirects(urlStr, headers = {}, maxRedirects = 5, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed,
      { headers },
      (res) => {
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          if (maxRedirects <= 0) {
            reject(new Error(`重定向次数过多: ${urlStr}`));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsed).toString();
          resolve(httpGetFollowRedirects(nextUrl, headers, maxRedirects - 1, timeoutMs));
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`HTTP ${code}: ${urlStr}`));
          return;
        }
        resolve(res);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`请求超时: ${urlStr}`));
    });
    req.on('error', reject);
  });
}

async function fetchText(urlStr, headers = {}) {
  const res = await httpGetFollowRedirects(urlStr, headers, 5, 20000);
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });
}

async function downloadFile(urlStr, destPath) {
  const res = await httpGetFollowRedirects(urlStr, {}, 5, 180000);
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    const fail = (err) => {
      out.destroy();
      try { fs.rmSync(destPath, { force: true }); } catch { /* ignore */ }
      reject(err);
    };
    res.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      out.close(() => resolve(destPath));
    });
    res.pipe(out);
  });
}

function unquoteYaml(val) {
  return String(val || '').trim().replace(/^['"]|['"]$/g, '');
}

function parseMacManifest(yamlText, baseUrl) {
  const versionMatch = yamlText.match(/^version:\s*(.+)$/m);
  if (!versionMatch) {
    throw new Error('更新清单缺少 version 字段');
  }
  const latestVersion = unquoteYaml(versionMatch[1]);

  let fileUrl = '';
  let fileSha512 = '';

  const filesSectionMatch = yamlText.match(/^files:\s*\r?\n((?:[ \t]+.*\r?\n?|\r?\n)*)/m);
  if (filesSectionMatch) {
    const lines = filesSectionMatch[1].split(/\r?\n/);
    const entries = [];
    let current = null;
    for (const line of lines) {
      const startMatch = line.match(/^\s*-\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (startMatch) {
        if (current) entries.push(current);
        current = { [startMatch[1]]: unquoteYaml(startMatch[2]) };
        continue;
      }
      const propMatch = line.match(/^\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (propMatch && current) {
        current[propMatch[1]] = unquoteYaml(propMatch[2]);
      }
    }
    if (current) entries.push(current);

    const zipEntry = entries.find((e) => e.url && /\.zip(\?|$)/i.test(e.url)) || entries[0];
    if (zipEntry) {
      fileUrl = zipEntry.url || '';
      fileSha512 = zipEntry.sha512 || '';
    }
  }

  if (!fileUrl) {
    const pathMatch = yamlText.match(/^path:\s*(.+)$/m);
    if (pathMatch) {
      fileUrl = unquoteYaml(pathMatch[1]);
    }
  }
  if (!fileSha512) {
    const shaMatch = yamlText.match(/^sha512:\s*(.+)$/m);
    if (shaMatch) {
      fileSha512 = unquoteYaml(shaMatch[1]);
    }
  }
  if (!fileUrl) {
    throw new Error('更新清单缺少安装包下载地址');
  }

  const downloadUrl = new URL(fileUrl, baseUrl).toString();
  return { latestVersion, downloadUrl, sha512: fileSha512 };
}

async function checkForUpdate(explicitAppPath) {
  if (process.platform !== 'darwin') {
    throw new Error('当前更新脚本仅支持 macOS');
  }
  const appPath = explicitAppPath || resolveAppPath();
  if (!appPath) {
    throw new Error('未找到 Antigravity.app，请在 config.json 中手动设置 appPath。');
  }

  const currentVersion = getCurrentVersion(appPath);
  const { url, updaterCacheDirName } = readAppUpdateConfig(appPath);
  const manifestUrl = new URL(`latest-${process.arch}-mac.yml`, url).toString();
  const yamlText = await fetchText(manifestUrl, { 'x-app-version': currentVersion });
  const { latestVersion, downloadUrl, sha512 } = parseMacManifest(yamlText, manifestUrl);
  const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', updaterCacheDirName);

  return {
    appPath,
    currentVersion,
    latestVersion,
    hasUpdate,
    downloadUrl,
    sha512,
    cacheDir
  };
}

function computeSha512Base64(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
    stream.on('error', reject);
  });
}

function verifyOfficialSignature(extractedAppPath) {
  execFileSync('codesign', ['--verify', '--deep', '--strict', extractedAppPath], {
    stdio: 'pipe'
  });

  // codesign -dv writes metadata to stderr; capture both stdout and stderr via spawnSync
  const res = spawnSync('codesign', ['-dv', '--verbose=2', extractedAppPath], {
    encoding: 'utf8'
  });
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status !== 0) {
    throw new Error(`代码签名校验失败: ${combined.trim()}`);
  }

  const requiredLines = [
    `Identifier=${EXPECTED_IDENTIFIER}`,
    `TeamIdentifier=${EXPECTED_TEAM_ID}`,
    `Authority=${EXPECTED_AUTHORITY}`
  ];
  for (const reqLine of requiredLines) {
    if (!combined.includes(reqLine)) {
      throw new Error(`官方 Google 签名校验未通过，缺少: ${reqLine}`);
    }
  }
}

async function stageAndVerifyUpdate(info, onStatus) {
  const report = typeof onStatus === 'function' ? onStatus : () => {};
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zh-upd-'));
  let keepTmp = false;

  try {
    if (!info.sha512) {
      throw new Error('更新清单缺少 SHA-512 校验值，已中止更新。');
    }

    let zipPath = '';
    const cachedZip = path.join(info.cacheDir, 'pending', 'Antigravity.zip');
    if (fs.existsSync(cachedZip)) {
      report('正在校验本地缓存安装包...');
      const cachedHash = await computeSha512Base64(cachedZip);
      if (cachedHash === info.sha512) {
        zipPath = cachedZip;
      }
    }

    if (!zipPath) {
      report(`正在下载官方安装包 v${info.latestVersion}...`);
      const downloadedZip = path.join(tmpDir, 'Antigravity.zip');
      await downloadFile(info.downloadUrl, downloadedZip);
      report('正在校验安装包 SHA-512...');
      const downloadedHash = await computeSha512Base64(downloadedZip);
      if (downloadedHash !== info.sha512) {
        fs.rmSync(downloadedZip, { force: true });
        throw new Error('安装包 SHA-512 校验不匹配，已删除文件并中止更新。');
      }
      zipPath = downloadedZip;
    }

    report('正在解压安装包...');
    const extractDir = path.join(tmpDir, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync('ditto', ['-xk', zipPath, extractDir]);

    const stagedApp = path.join(extractDir, 'Antigravity.app');
    if (!fs.existsSync(stagedApp)) {
      throw new Error('解压后的安装包中未找到 Antigravity.app');
    }

    report('正在校验 Google 官方代码签名...');
    verifyOfficialSignature(stagedApp);

    keepTmp = true;
    return { tmpDir, stagedApp };
  } finally {
    if (!keepTmp) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

function shQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

function appleScriptString(str) {
  return `"${String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function spawnDetachedInstaller({
  appPath,
  tmpDir,
  stagedApp,
  waitPid,
  nodeBin,
  relaunch = true,
  currentUser
}) {
  const user = currentUser || os.userInfo().username;
  const logPath = path.join(ROOT_DIR, 'update.log');
  const patchScript = path.join(ROOT_DIR, 'src', 'cli', 'patch.js');
  const backupsDir = path.join(ROOT_DIR, 'backups');
  const bakPath = path.join(tmpDir, 'Antigravity.app.bak');
  const installRootPath = path.join(tmpDir, 'install-root.sh');
  const runnerPath = path.join(tmpDir, 'runner.sh');

  const installRootScript = [
    '#!/bin/bash',
    'set -euo pipefail',
    `APP_PATH=${shQuote(appPath)}`,
    `STAGED_APP=${shQuote(stagedApp)}`,
    `BAK_PATH=${shQuote(bakPath)}`,
    `NODE_BIN=${shQuote(nodeBin)}`,
    `PATCH_SCRIPT=${shQuote(patchScript)}`,
    `BACKUPS_DIR=${shQuote(backupsDir)}`,
    `CURRENT_USER=${shQuote(user)}`,
    'echo "[antigravity-zh] 正在替换应用: $APP_PATH"',
    'rm -rf "$BAK_PATH"',
    'mv "$APP_PATH" "$BAK_PATH"',
    'if ! mv "$STAGED_APP" "$APP_PATH"; then',
    '  echo "[antigravity-zh] 移动新应用失败，正在回滚..."',
    '  mv "$BAK_PATH" "$APP_PATH" || true',
    '  exit 1',
    'fi',
    'echo "[antigravity-zh] 正在重新打入汉化补丁并签名..."',
    'if ! "$NODE_BIN" "$PATCH_SCRIPT"; then',
    '  echo "[antigravity-zh] 打补丁失败，正在回滚至原版..."',
    '  rm -rf "$APP_PATH"',
    '  mv "$BAK_PATH" "$APP_PATH" || true',
    '  exit 1',
    'fi',
    'rm -rf "$BAK_PATH"',
    'chown -R "${CURRENT_USER}:staff" "$BACKUPS_DIR" 2>/dev/null || true',
    'echo "[antigravity-zh] 更新及重新汉化完成！"',
    ''
  ].join('\n');

  const adminShellCmd = `/bin/bash ${shQuote(installRootPath)} >> ${shQuote(logPath)} 2>&1`;
  const osascriptExec = `do shell script ${appleScriptString(adminShellCmd)} with administrator privileges with prompt ${appleScriptString('Antigravity 汉化助手需要管理员权限以完成版本更新并重新打补丁。')}`;
  const failAlertScript = `display alert ${appleScriptString('Antigravity 更新失败')} message ${appleScriptString(`更新或重新汉化失败，请查看日志：${logPath}`)} as critical`;

  const runnerScript = [
    '#!/bin/bash',
    'set -u',
    `LOG_PATH=${shQuote(logPath)}`,
    `APP_PATH=${shQuote(appPath)}`,
    `APP_DIR=$(dirname "$APP_PATH")`,
    `TMP_DIR=${shQuote(tmpDir)}`,
    `INSTALL_SCRIPT=${shQuote(installRootPath)}`,
    `WAIT_PID=${shQuote(waitPid ? String(waitPid) : '')}`,
    `RELAUNCH=${relaunch ? '1' : '0'}`,
    'echo "=== $(date \'+%Y-%m-%d %H:%M:%S\') 开始更新 ===" >> "$LOG_PATH"',
    'if [ -n "$WAIT_PID" ]; then',
    '  for _ in $(seq 1 120); do',
    '    if ! kill -0 "$WAIT_PID" 2>/dev/null; then',
    '      break',
    '    fi',
    '    sleep 0.5',
    '  done',
    'fi',
    'STATUS=0',
    'if [ -w "$APP_PATH" ] && [ -w "$APP_DIR" ]; then',
    '  /bin/bash "$INSTALL_SCRIPT" >> "$LOG_PATH" 2>&1 || STATUS=$?',
    'else',
    `  osascript -e ${shQuote(osascriptExec)} >> "$LOG_PATH" 2>&1 || STATUS=$?`,
    'fi',
    'rm -rf "$TMP_DIR"',
    'if [ "$STATUS" -eq 0 ]; then',
    '  if [ "$RELAUNCH" = "1" ]; then',
    '    open -a "$APP_PATH" >> "$LOG_PATH" 2>&1 || true',
    '  fi',
    'else',
    '  echo "=== 更新失败 (exit $STATUS) ===" >> "$LOG_PATH"',
    `  osascript -e ${shQuote(failAlertScript)} >/dev/null 2>&1 || true`,
    'fi',
    ''
  ].join('\n');

  fs.writeFileSync(installRootPath, installRootScript, { encoding: 'utf8', mode: 0o700 });
  fs.writeFileSync(runnerPath, runnerScript, { encoding: 'utf8', mode: 0o700 });

  const child = spawn('/bin/bash', [runnerPath], {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();
}

async function main() {
  if (process.platform !== 'darwin') {
    console.log('[antigravity-zh] 当前自动更新辅助脚本仅支持 macOS。');
    return;
  }

  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const noRelaunch = args.includes('--no-relaunch');

  const info = await checkForUpdate();
  if (checkOnly) {
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  if (!info.hasUpdate) {
    console.log(`[antigravity-zh] 当前已是最新版本 (v${info.currentVersion})。`);
    return;
  }

  const nodeBin = findNodeBinary();
  if (!nodeBin) {
    throw new Error('未检测到 Node.js，请在 config.json 中设置 nodePath 或安装 Node.js。');
  }

  console.log(`[antigravity-zh] 发现新版本: v${info.currentVersion} -> v${info.latestVersion}`);
  const { tmpDir, stagedApp } = await stageAndVerifyUpdate(info, (msg) => {
    console.log(`[antigravity-zh] ${msg}`);
  });

  let waitPid = '';
  try {
    const out = execSync('ps -eo pid,comm', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of out.split('\n')) {
      if (line.includes('/Antigravity.app/Contents/MacOS/Antigravity')) {
        const pid = line.trim().split(/\s+/)[0];
        if (pid) {
          waitPid = pid;
          break;
        }
      }
    }
  } catch {
    // Ignore process inspection failure
  }

  console.log('[antigravity-zh] 校验通过，正在启动独立更新程序...');
  spawnDetachedInstaller({
    appPath: info.appPath,
    tmpDir,
    stagedApp,
    waitPid,
    nodeBin,
    relaunch: !noRelaunch,
    currentUser: os.userInfo().username
  });

  if (waitPid) {
    console.log('[antigravity-zh] 正在请求退出 Antigravity 以完成替换...');
    try {
      execFileSync('osascript', ['-e', 'tell application "Antigravity" to quit'], {
        stdio: 'ignore'
      });
    } catch {
      console.log('[antigravity-zh] 请手动退出 Antigravity (Cmd + Q) 以继续更新。');
    }
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[antigravity-zh] 更新失败:', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  findNodeBinary,
  checkForUpdate,
  stageAndVerifyUpdate,
  spawnDetachedInstaller
};
