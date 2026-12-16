'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const asar = require('@electron/asar');
const {
  ROOT_DIR,
  CONFIG_PATH,
  BACKUP_DIR,
  HOOK_MARKER,
  readJson,
  resolveAppPath,
  getAsarPath,
  adhocCodesign
} = require('./common');

async function main() {
  const cfg = readJson(CONFIG_PATH, {});
  const appPath = resolveAppPath();
  if (!appPath) {
    console.error('[antigravity-zh] 未找到 Antigravity.app，请在 config.json 中手动设置 appPath。');
    process.exit(1);
  }

  const asarPath = getAsarPath(appPath);
  const hookEntryPath = path.join(ROOT_DIR, 'src/hook/zh-hook.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zh-'));

  try {
    console.log(`[antigravity-zh] 目标应用: ${appPath}`);
    console.log('[antigravity-zh] 正在解包 app.asar...');
    asar.extractAll(asarPath, tmpDir);

    const mainJsPath = path.join(tmpDir, 'dist/main.js');
    const pkgPath = path.join(tmpDir, 'package.json');
    if (!fs.existsSync(mainJsPath)) {
      throw new Error(`未在 app.asar 中找到 dist/main.js`);
    }

    const pkg = readJson(pkgPath, {});
    let mainJs = fs.readFileSync(mainJsPath, 'utf8');
    const alreadyPatched = mainJs.includes(HOOK_MARKER);

    if (!alreadyPatched) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const backupAsar = path.join(BACKUP_DIR, 'app.asar.orig');
      fs.copyFileSync(asarPath, backupAsar);
      fs.writeFileSync(
        path.join(BACKUP_DIR, 'meta.json'),
        JSON.stringify(
          {
            appPath,
            version: pkg.version || 'unknown',
            backedUpAt: new Date().toISOString()
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
      console.log(`[antigravity-zh] 已备份原版 app.asar (v${pkg.version || 'unknown'})`);
    } else {
      console.log('[antigravity-zh] 检测到已注入过 Loader，将更新 Loader 文件...');
    }

    const loaderPath = path.join(tmpDir, 'dist/zh-loader.js');
    const loaderCode = [
      "'use strict';",
      'try {',
      `  require(${JSON.stringify(hookEntryPath)});`,
      '} catch (err) {',
      "  console.error('[antigravity-zh] hook load failed:', err && err.message ? err.message : err);",
      '}',
      ''
    ].join('\n');
    fs.writeFileSync(loaderPath, loaderCode, 'utf8');

    if (!alreadyPatched) {
      const injectLine = `require('./zh-loader.js'); ${HOOK_MARKER}\n`;
      if (mainJs.startsWith('"use strict";\n')) {
        mainJs = '"use strict";\n' + injectLine + mainJs.slice('"use strict";\n'.length);
      } else if (mainJs.startsWith('"use strict";\r\n')) {
        mainJs = '"use strict";\r\n' + injectLine + mainJs.slice('"use strict";\r\n'.length);
      } else {
        mainJs = injectLine + mainJs;
      }
      fs.writeFileSync(mainJsPath, mainJs, 'utf8');
    }

    const tempAsar = asarPath + '.zh-tmp';
    console.log('[antigravity-zh] 正在重新打包 app.asar...');
    await asar.createPackageWithOptions(tmpDir, tempAsar, {
      unpack: '{icon.ico,**/*.node}'
    });

    fs.renameSync(tempAsar, asarPath);

    if (cfg.codesign !== false && process.platform === 'darwin') {
      console.log('[antigravity-zh] 正在进行 macOS 本地签名 (codesign)...');
      adhocCodesign(appPath);
    }

    console.log('[antigravity-zh] 汉化补丁安装成功！请重启 Antigravity 客户端生效。');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  if (err && (err.code === 'EBUSY' || err.code === 'EPERM') && process.platform === 'win32') {
    console.error('[antigravity-zh] 文件被占用，请先完全退出 Antigravity 客户端后再运行补丁。');
  } else {
    console.error('[antigravity-zh] 补丁安装失败:', err);
  }
  process.exit(1);
});
