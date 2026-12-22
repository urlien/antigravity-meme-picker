'use strict';

/**
 * Antigravity Meme Picker — Standalone ASAR Custom-Theme Hook Patcher
 * Zero external dependencies. Compatible with both legacy BrowserWindow (win.webContents)
 * and Antigravity 2.42.0+ BaseWindow + WebContentsView (hubContents).
 *
 * Usage:
 *   node patch-hook.cjs [--asar <path>] [--check] [--dry-run] [--uninstall]
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, execSync } = require('node:child_process');

const BLOCK_SIZE = 4 * 1024 * 1024;
const MARKER_START = '// === Antigravity custom-theme injection hook v1 (start) ===';
const MARKER_END = '// === Antigravity custom-theme injection hook v1 (end) ===';
const HUB_SIGNATURE = '__agThemeWc';
const ANCHOR = 'void loadHubWindowUrl(win, url, { skipBootstrapMint });';

const THEME_HOOK = MARKER_START + '\n' +
`        const __agThemeWc = (typeof hubContents !== 'undefined' && hubContents) ? hubContents : (win && win.webContents);
        if (__agThemeWc && typeof __agThemeWc.on === 'function') {
            __agThemeWc.on('dom-ready', () => {
                try {
                    if (__agThemeWc.isDestroyed?.()) return;
                    const path_ = require('path');
                    const fs_ = require('fs');
                    const dirs = [
                        path_.join(process.resourcesPath, 'custom-theme'),
                        path_.join(process.env.APPDATA || '', 'Antigravity', 'custom-theme')
                    ];
                    const readThemeFile = (name) => {
                        for (const d of dirs) {
                            try {
                                const f = path_.join(d, name);
                                if (fs_.existsSync(f)) return fs_.readFileSync(f, 'utf8');
                            } catch (e) { }
                        }
                        return null;
                    };
                    const css = readThemeFile('current.css');
                    if (css && css.trim()) __agThemeWc.insertCSS(css).catch(() => { });
                    const js = readThemeFile('current.js');
                    if (js && js.trim()) __agThemeWc.executeJavaScript(js, true).catch(() => { });
                } catch (e) { }
            });
        }
        ` + MARKER_END + '\n\n';

function parseArgs(argv) {
  const opts = { asar: null, check: false, dryRun: false, uninstall: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--uninstall') opts.uninstall = true;
    else if (a === '--asar' && argv[i + 1]) opts.asar = argv[++i];
  }
  return opts;
}

function findAntigravityAsar() {
  const localApp = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const candidates = [
    process.env.AGY_ASAR_PATH,
    'D:\\Antigravity\\resources\\app.asar',
    path.join(localApp, 'Programs', 'Antigravity', 'resources', 'app.asar'),
    path.join(localApp, 'Programs', 'antigravity', 'resources', 'app.asar'),
    path.join(progFiles, 'Antigravity', 'resources', 'app.asar'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function isAntigravityRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq Antigravity.exe" /NH', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return /Antigravity\.exe/i.test(out);
  } catch {
    return false;
  }
}

function computeIntegrity(buf) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const blocks = [];
  for (let off = 0; off < buf.length; off += BLOCK_SIZE) {
    const slice = buf.subarray(off, Math.min(off + BLOCK_SIZE, buf.length));
    blocks.push(crypto.createHash('sha256').update(slice).digest('hex'));
  }
  if (blocks.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  }
  return { algorithm: 'SHA256', hash, blockSize: BLOCK_SIZE, blocks };
}

function readAsarHeader(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const pre = Buffer.alloc(16);
    fs.readSync(fd, pre, 0, 16, 0);
    const sizeHeaderPayload = pre.readUInt32LE(0);
    const headerSize = pre.readUInt32LE(4);
    const jsonLen = pre.readUInt32LE(12);
    if (sizeHeaderPayload !== 4 || jsonLen === 0 || jsonLen > headerSize) {
      throw new Error('Invalid ASAR header format');
    }
    const jsonBuf = Buffer.alloc(jsonLen);
    fs.readSync(fd, jsonBuf, 0, jsonLen, 16);
    const header = JSON.parse(jsonBuf.toString('utf8'));
    return { header, dataOffset: 8 + headerSize };
  } finally {
    fs.closeSync(fd);
  }
}

function getEntry(header, relPath) {
  let cur = header;
  for (const part of relPath.split('/').filter(Boolean)) {
    cur = cur && cur.files && cur.files[part];
    if (!cur) return null;
  }
  return cur;
}

function readAsarFile(asarPath, relPath) {
  const { header, dataOffset } = readAsarHeader(asarPath);
  const entry = getEntry(header, relPath);
  if (!entry || entry.files || entry.unpacked) return null;
  const fd = fs.openSync(asarPath, 'r');
  try {
    const buf = Buffer.alloc(entry.size);
    fs.readSync(fd, buf, 0, entry.size, dataOffset + parseInt(entry.offset, 10));
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

function patchAsar(srcAsar, destAsar, replacements) {
  const { header, dataOffset } = readAsarHeader(srcAsar);
  const newHeader = JSON.parse(JSON.stringify(header));
  const chunks = [];
  let nextOffset = 0;

  function walk(node, prefix) {
    if (!node || !node.files) return;
    for (const [name, entry] of Object.entries(node.files)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (entry.files) {
        walk(entry, rel);
      } else if (entry.unpacked || entry.link !== undefined) {
        // Keep metadata intact
      } else if (replacements.has(rel)) {
        const buf = replacements.get(rel);
        entry.size = buf.length;
        entry.offset = String(nextOffset);
        if (entry.integrity) entry.integrity = computeIntegrity(buf);
        chunks.push({ kind: 'buf', buf });
        nextOffset += buf.length;
      } else {
        const origOffset = parseInt(entry.offset, 10);
        const origSize = entry.size;
        entry.offset = String(nextOffset);
        chunks.push({ kind: 'src', offset: dataOffset + origOffset, size: origSize });
        nextOffset += origSize;
      }
    }
  }

  walk(newHeader, '');

  const jsonBuf = Buffer.from(JSON.stringify(newHeader), 'utf8');
  const padLen = (4 - (jsonBuf.length % 4)) % 4;
  const headerSize = jsonBuf.length + padLen + 8;

  const pre = Buffer.alloc(16);
  pre.writeUInt32LE(4, 0);
  pre.writeUInt32LE(headerSize, 4);
  pre.writeUInt32LE(headerSize - 4, 8);
  pre.writeUInt32LE(jsonBuf.length, 12);

  const inFd = fs.openSync(srcAsar, 'r');
  const outFd = fs.openSync(destAsar, 'w');
  try {
    fs.writeSync(outFd, pre);
    fs.writeSync(outFd, jsonBuf);
    if (padLen > 0) fs.writeSync(outFd, Buffer.alloc(padLen));

    const copyBuf = Buffer.allocUnsafe(1024 * 1024);
    for (const ch of chunks) {
      if (ch.kind === 'buf') {
        fs.writeSync(outFd, ch.buf);
      } else {
        let remaining = ch.size;
        let pos = ch.offset;
        while (remaining > 0) {
          const toRead = Math.min(remaining, copyBuf.length);
          const n = fs.readSync(inFd, copyBuf, 0, toRead, pos);
          if (n <= 0) throw new Error('Unexpected EOF while copying ASAR payload');
          fs.writeSync(outFd, copyBuf, 0, n);
          pos += n;
          remaining -= n;
        }
      }
    }
  } finally {
    fs.closeSync(inFd);
    fs.closeSync(outFd);
  }
}

function stripMarkerSection(source, startMarker, endMarker) {
  let text = source;
  while (true) {
    const s = text.indexOf(startMarker);
    const e = s >= 0 ? text.indexOf(endMarker, s + startMarker.length) : -1;
    if (s < 0 || e <= s) break;
    text = text.slice(0, s).replace(/\s+$/, '') + '\n' + text.slice(e + endMarker.length).replace(/^\s+/, '');
  }
  return text;
}

function inspectStatus(utilsText) {
  if (!utilsText.includes(MARKER_START)) return 'missing';
  if (utilsText.includes(HUB_SIGNATURE)) return 'ok-v2';
  return 'legacy-win-webcontents';
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const asarPath = opts.asar || findAntigravityAsar();
  if (!asarPath || !fs.existsSync(asarPath)) {
    console.error('[X] 找不到 Antigravity app.asar');
    process.exit(1);
  }

  const pkgBuf = readAsarFile(asarPath, 'package.json');
  const pkgVersion = pkgBuf ? (JSON.parse(pkgBuf.toString('utf8')).version || 'unknown') : 'unknown';
  const utilsBuf = readAsarFile(asarPath, 'dist/utils.js');
  if (!utilsBuf) {
    console.error('[X] app.asar 中未找到 dist/utils.js');
    process.exit(1);
  }
  const origUtils = utilsBuf.toString('utf8');
  const status = inspectStatus(origUtils);

  if (opts.check) {
    console.log(`STATUS=${status} VERSION=${pkgVersion}`);
    process.exit(status === 'ok-v2' ? 0 : 2);
  }

  if (!opts.uninstall && status === 'ok-v2') {
    console.log(`[+] app.asar (${pkgVersion}) 已包含兼容 2.42+ (hubContents) 的注入 Hook，无需重复修补。`);
    process.exit(0);
  }

  if (opts.uninstall && status === 'missing') {
    console.log('[+] app.asar 中未检测到 custom-theme 注入 Hook，无需清理。');
    process.exit(0);
  }

  if (!opts.dryRun && isAntigravityRunning()) {
    console.error('[!] 检测到 Antigravity.exe 正在运行，无法替换 app.asar。');
    console.error('    请先完全退出 Antigravity（托盘图标右键 -> Quit）后再重新运行安装脚本。');
    process.exit(3);
  }

  const cleaned = stripMarkerSection(origUtils, MARKER_START, MARKER_END);
  let nextUtils = cleaned;
  if (!opts.uninstall) {
    const idx = cleaned.indexOf(ANCHOR);
    if (idx < 0) {
      console.error('[X] 未能在 dist/utils.js 中找到注入锚点:', ANCHOR);
      process.exit(1);
    }
    const lineStart = cleaned.lastIndexOf('\n', idx) + 1;
    nextUtils = cleaned.slice(0, lineStart) + THEME_HOOK + cleaned.slice(lineStart);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-meme-hook-'));
  try {
    const verifyJs = path.join(tmpDir, 'utils.js');
    fs.writeFileSync(verifyJs, nextUtils, 'utf8');
    execFileSync(process.execPath, ['--check', verifyJs]);

    const stagedAsar = opts.dryRun
      ? path.join(tmpDir, 'app.asar.staged')
      : path.join(path.dirname(asarPath), 'app.asar.meme-staged');

    patchAsar(asarPath, stagedAsar, new Map([['dist/utils.js', Buffer.from(nextUtils, 'utf8')]]));

    // Read back and verify
    const verifyUtils = readAsarFile(stagedAsar, 'dist/utils.js')?.toString('utf8') || '';
    const verifyStatus = inspectStatus(verifyUtils);
    if (!opts.uninstall && verifyStatus !== 'ok-v2') {
      throw new Error(`Post-patch verification failed: ${verifyStatus}`);
    }
    if (opts.uninstall && verifyStatus !== 'missing') {
      throw new Error(`Post-uninstall verification failed: ${verifyStatus}`);
    }

    if (opts.dryRun) {
      console.log(`[dry-run] 验证通过 (Antigravity ${pkgVersion}, ${status} -> ${verifyStatus})，未修改真实 app.asar。`);
      return;
    }

    const stockBak = path.join(path.dirname(asarPath), `app.asar.stock-backup-${pkgVersion}`);
    if (status === 'missing' && !fs.existsSync(stockBak)) {
      fs.copyFileSync(asarPath, stockBak);
      console.log(`[+] 已备份原版 app.asar 至: ${stockBak}`);
    }

    fs.renameSync(stagedAsar, asarPath);
    console.log(`[+] 已成功${opts.uninstall ? '移除' : '升级'} app.asar (${pkgVersion}) 注入 Hook (${status} -> ${verifyStatus})！`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
