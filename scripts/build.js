/**
 * Bundles src/*.js into dist/reno_modeling_toolkit.js for Blockbench.
 * Plugin id must match filename: reno_modeling_toolkit.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PLUGIN_ID = 'reno_modeling_toolkit';
const OUT = path.join(ROOT, 'dist', `${PLUGIN_ID}.js`);
const LEGACY_OUTS = [
  path.join(ROOT, 'dist', 'tri_cube.js'),
  path.join(ROOT, 'dist', 'tri_cube_tool.js'),
];

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const chunks = [
  read('src/math/vec3.js'),
  '  registerVec3(TriCube);',
  '',
  read('src/math/cube_from_points.js'),
  '  registerCubeFromPoints(TriCube);',
  '',
  read('src/math/cube_from_four_points.js'),
  '  registerCubeFromFourPoints(TriCube);',
  '',
  read('src/math/triangle_from_points.js'),
  '  registerTriangleFromPoints(TriCube);',
  '',
  read('src/math/pivot_transfer.js'),
  '  registerPivotTransfer(TriCube);',
  '',
  read('src/math/edge_bridge.js'),
  '  registerEdgeBridge(TriCube);',
  '',
  read('src/math/panel_join.js'),
  '  registerPanelJoin(TriCube);',
  '',
  read('src/math/uv_aspect.js'),
  '  registerUvAspect(TriCube);',
  '',
  read('src/math/uv_arrange.js'),
  '  registerUvArrange(TriCube);',
  '',
  read('src/math/hidden_faces.js'),
  '  registerHiddenFaces(TriCube);',
  '',
  read('src/snap/pick_snap.js'),
  '  registerPickSnap(TriCube);',
  '',
  read('src/preview/pick_gizmo.js'),
  '  registerPickGizmo(TriCube);',
  '',
  read('src/blockbench/space.js'),
  '  registerSpace(TriCube);',
  '',
  read('src/blockbench/pivot.js'),
  '  registerPivot(TriCube);',
  '',
  read('src/blockbench/copy_uv.js'),
  '  registerCopyUv(TriCube);',
  '',
  read('src/blockbench/tri_fill_uv.js'),
  '  registerTriFillUv(TriCube);',
  '',
  read('src/blockbench/uv_aspect_lock.js'),
  '  registerUvAspectLock(TriCube);',
  '',
  read('src/blockbench/uv_arrange_action.js'),
  '  registerUvArrangeAction(TriCube);',
  '',
  read('src/blockbench/hidden_faces_action.js'),
  '  registerHiddenFacesAction(TriCube);',
  '',
  read('src/blockbench/tint_tools.js'),
  '  registerTintTools(TriCube);',
  '',
  read('src/blockbench/scene_space.js'),
  '  registerSceneSpace(TriCube);',
  '',
  read('src/tool/tri_cube_tool.js'),
  '  registerTriCubeTool(TriCube);',
  '',
  read('src/tool/quad_cube_tool.js'),
  '  registerQuadCubeTool(TriCube);',
  '',
  read('src/tool/tri_fill_tool.js'),
  '  registerTriFillTool(TriCube);',
  '',
  read('src/tool/pivot_snap_tool.js'),
  '  registerPivotSnapTool(TriCube);',
  '',
  read('src/tool/panel_join_tool.js'),
  '  registerPanelJoinTool(TriCube);',
  '',
  read('src/tool/edge_bridge_tool.js'),
  '  registerEdgeBridgeTool(TriCube);',
  '',
  read('src/entry.js'),
  '  registerTriCubePlugin(TriCube);',
  '  window.RenoToolkit = TriCube;',
  '  window.TriCube = TriCube;',
];

const output = `/**
 * Reno's Modeling Toolkit v${version} — BUILT FILE (${PLUGIN_ID}.js)
 * Remove any old tri_cube / tri_cube_tool plugin in Blockbench and load THIS file.
 */
(() => {
  const PLUGIN_VERSION = '${version}';
  const TriCube = {};

${chunks.join('\n')}
})();
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, output, 'utf8');

const ABOUT_SRC = path.join(ROOT, 'about.md');
const ABOUT_OUT = path.join(ROOT, 'dist', 'about.md');
if (fs.existsSync(ABOUT_SRC)) {
  fs.copyFileSync(ABOUT_SRC, ABOUT_OUT);
} else {
  console.warn('Missing about.md — Blockbench dev reload may log CDN 404 errors');
}

for (const legacyPath of LEGACY_OUTS) {
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
    console.log(`Removed stale ${path.relative(ROOT, legacyPath)} (use ${PLUGIN_ID}.js instead)`);
  }
}
console.log(`Built dist/${PLUGIN_ID}.js (v${version})`);
