#!/usr/bin/env node
/**
 * Ensures the Electron binary is extracted cleanly under Node 26+ (works around an
 * extract-zip early-exit issue in electron's postinstall script on Node 26).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

try {
  const electronPkgPath = require.resolve('electron/package.json');
  const electronDir = path.dirname(electronPkgPath);
  const pathTxt = path.join(electronDir, 'path.txt');
  const distBin = path.join(electronDir, 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');

  if (fs.existsSync(pathTxt) && fs.existsSync(distBin)) {
    process.exit(0);
  }

  const { version } = JSON.parse(fs.readFileSync(electronPkgPath, 'utf8'));
  const cacheRoot = path.join(os.homedir(), '.cache', 'electron');
  if (!fs.existsSync(cacheRoot)) process.exit(0);

  const zipName = `electron-v${version}-${process.platform}-${process.arch}.zip`;
  let foundZip = null;
  for (const entry of fs.readdirSync(cacheRoot)) {
    const candidate = path.join(cacheRoot, entry, zipName);
    if (fs.existsSync(candidate)) {
      foundZip = candidate;
      break;
    }
  }

  if (foundZip && process.platform !== 'win32') {
    fs.mkdirSync(path.join(electronDir, 'dist'), { recursive: true });
    execFileSync('unzip', ['-q', '-o', foundZip, '-d', path.join(electronDir, 'dist')]);
    fs.writeFileSync(pathTxt, process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron');
    console.log(`[ensure-electron] Restored Electron v${version} binary.`);
  }
} catch {
  // non-fatal
}
