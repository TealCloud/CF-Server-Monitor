#!/usr/bin/env node
import { execSync } from 'child_process';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

console.log('Cleaning dist directory...');
if (fs.existsSync(distDir)) {
  fs.removeSync(distDir);
}

console.log('Building frontend...');
execSync('npx vite build', { cwd: rootDir, stdio: 'inherit' });

console.log('Copying static assets...');
if (fs.existsSync(publicDir)) {
  fs.copySync(publicDir, distDir, { overwrite: false });
  console.log('Copied all static assets');
}

// 重命名为 dashboard.html，避免 ASSETS 直接拦截首页
const indexHtmlPath = path.join(distDir, 'index.html');
const dashboardHtmlPath = path.join(distDir, 'dashboard.html');
if (fs.existsSync(indexHtmlPath)) {
  fs.renameSync(indexHtmlPath, dashboardHtmlPath);
  console.log('Renamed index.html → dashboard.html');
}

// Keep the native dashboard bundle for the management route.
const themeDir = path.join(rootDir, 'themes', 'tealcloud-monitor');
const themeDist = path.join(themeDir, 'dist');
const themeAssets = 'tealcloud-monitor-assets';
console.log('Building TealCloud Monitor...');
execSync('npm ci --include=dev --no-audit --no-fund', { cwd: themeDir, stdio: 'inherit' });
execSync('npm run build:worker', { cwd: themeDir, stdio: 'inherit' });
fs.copyFileSync(path.join(themeDist, 'index.html'), path.join(distDir, 'tealcloud-monitor.html'));
fs.copySync(path.join(themeDist, themeAssets), path.join(distDir, themeAssets));

console.log('Build complete!');
