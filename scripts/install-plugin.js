/**
 * Optional: copy built plugin to Blockbench plugins folder.
 * Prefer loading dist/reno_modeling_toolkit.js directly from the repo.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const PLUGIN_ID = 'reno_modeling_toolkit';
const src = path.join(ROOT, 'dist', `${PLUGIN_ID}.js`);
const about = path.join(ROOT, 'dist', 'about.md');
const destDir = path.join(os.homedir(), 'AppData', 'Roaming', 'Blockbench', 'plugins');
const dest = path.join(destDir, `${PLUGIN_ID}.js`);
const destAbout = path.join(destDir, 'about.md');
const legacyFiles = [
  path.join(destDir, 'tri_cube.js'),
  path.join(destDir, 'tri_cube_tool.js'),
];

if (!fs.existsSync(src)) {
  console.error(`Missing dist/${PLUGIN_ID}.js — run: npm run build`);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
if (fs.existsSync(about)) fs.copyFileSync(about, destAbout);
for (const legacy of legacyFiles) {
  if (fs.existsSync(legacy)) {
    fs.unlinkSync(legacy);
    console.log(`Removed legacy ${path.basename(legacy)}`);
  }
}
console.log(`Installed ${dest}`);
if (fs.existsSync(about)) console.log(`Installed ${destAbout}`);
console.log('Remove old tri_cube / tri_cube_tool plugin in Blockbench if still listed, then reload plugins.');
