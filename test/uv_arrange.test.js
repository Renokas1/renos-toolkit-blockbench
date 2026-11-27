/**
 * Unit tests for spatial UV arrangement (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadUvArrangeMath() {
  const TriCube = {};
  const sandbox = { TriCube, console, Math };
  for (const [rel, reg] of [
    ['src/math/vec3.js', 'registerVec3(TriCube);'],
    ['src/math/uv_arrange.js', 'registerUvArrange(TriCube);'],
  ]) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code + '\n' + reg, sandbox);
  }
  return TriCube;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function approx(a, b, eps = 1e-2) {
  return Math.abs(a - b) <= eps;
}

/** Build [TL, TR, BR, BL] of a rectangle in XY plane (Z=0, normal +Z) rotated by deg around Z. */
function makeQuadXY(cx, cy, w, h, rotDeg = 0) {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const pt = (lx, ly) => [cx + lx * c - ly * s, cy + lx * s + ly * c, 0];
  return {
    corners: [pt(-w / 2, h / 2), pt(w / 2, h / 2), pt(w / 2, -h / 2), pt(-w / 2, -h / 2)],
    normal: [0, 0, 1],
  };
}

function run() {
  const TriCube = loadUvArrangeMath();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('uv_arrange');

  test('arranges 3-panel headlight (main, tilted upper brow, steep right strip) matching 3D spatial layout', () => {
    // Mirrors user's headlight layout:
    // 0: main bottom panel (10x5) at (0, 0), 0 deg
    // 1: upper brow (8x2.5) above main at (-0.5, 4), tilted -10 deg
    // 2: right steep strip (6x1.5) to the right at (6, 0.5), rotated -75 deg (nearly vertical!)
    const faces = [
      makeQuadXY(0, 0, 10, 5, 0),
      makeQuadXY(-0.5, 4, 8, 2.5, -10),
      makeQuadXY(6, 0.5, 6, 1.5, -75),
    ];

    const layout = TriCube.computeSpatialUvLayout(faces, {
      uvWidth: 16,
      uvHeight: 16,
      margin: 0.5,
      cameraDir: [0, 0, -1],
      cameraUp: [0, 1, 0],
      cameraRight: [1, 0, 0],
    });

    assert(layout.valid && layout.placements.length === 3, 'expected 3 valid placements');

    const [pMain, pBrow, pRight] = layout.placements;
    const center = (uv) => [(uv[0] + uv[2]) / 2, (uv[1] + uv[3]) / 2];
    const size = (uv) => [uv[2] - uv[0], uv[3] - uv[1]];

    const cMain = center(pMain.uv);
    const cBrow = center(pBrow.uv);
    const cRight = center(pRight.uv);
    const sMain = size(pMain.uv);
    const sRight = size(pRight.uv);

    // Rotations: main=0, slightly tilted brow=0, steep -75 deg right strip=270 (standing upright!)
    assert(pMain.rotation === 0, `main rot ${pMain.rotation}`);
    assert(pBrow.rotation === 0, `brow rot ${pBrow.rotation}`);
    assert(pRight.rotation === 270, `expected steep right strip rot 270, got ${pRight.rotation}`);

    // Spatial positions: brow is ABOVE main (smaller V); right strip is to the RIGHT of main (larger U)
    assert(cBrow[1] < cMain[1], `brow V=${cBrow[1]} should be above main V=${cMain[1]}`);
    assert(cRight[0] > cMain[0], `right strip U=${cRight[0]} should be right of main U=${cMain[0]}`);

    // Right strip UV box is TALL and SKINNY (height > width) matching its ~vertical 3D orientation
    assert(sRight[1] > sRight[0] * 3, `right strip should be tall & skinny, got ${sRight}`);

    // Uniform texel density: main 10x5 has aspect 2:1
    assert(approx(sMain[0] / sMain[1], 2.0, 0.02), `main UV aspect ${sMain[0] / sMain[1]}`);

    // Everything fits cleanly inside [0..16] x [0..16]
    for (const p of layout.placements) {
      for (const v of p.uv) {
        assert(v >= 0 && v <= 16, `UV out of bounds: ${p.uv}`);
      }
    }
  });

  test('chooses 90 and 180 rotations accurately for rotated faces', () => {
    const rot90 = TriCube.pickBestUvRotation([0, -1], [1, 0]); // TL->TR up, TL->BL right
    assert(rot90.rotation === 90 && rot90.swapped, `expected 90, got ${rot90.rotation}`);

    const rot180 = TriCube.pickBestUvRotation([-1, 0], [0, -1]); // upside down
    assert(rot180.rotation === 180 && !rot180.swapped, `expected 180, got ${rot180.rotation}`);
  });

  test('works when viewing a model from the side (+X looking toward -X)', () => {
    // Two side panels lying on X = 8, normal +X; camera looking toward -X
    const panelFront = {
      corners: [
        [8, 4, 4], // TL (+Z is left when facing +X)
        [8, 4, 0], // TR (-Z is right when facing +X)
        [8, 0, 0], // BR
        [8, 0, 4], // BL
      ],
      normal: [1, 0, 0],
    };
    const panelRear = {
      corners: [
        [8, 4, 8],
        [8, 4, 4],
        [8, 0, 4],
        [8, 0, 8],
      ],
      normal: [1, 0, 0],
    };

    const layout = TriCube.computeSpatialUvLayout([panelFront, panelRear], {
      uvWidth: 16,
      uvHeight: 16,
      margin: 0,
      cameraDir: [-1, 0, 0],
      cameraUp: [0, 1, 0],
      cameraRight: [0, 0, -1],
    });
    assert(layout.valid, 'expected valid side projection');
    // panelRear (Z=4..8) is to the LEFT of panelFront (Z=0..4) when looking at +X
    assert(layout.placements[1].uv[0] < layout.placements[0].uv[0], 'rear panel should be left of front panel');
    assert(approx(layout.placements[1].uv[2], layout.placements[0].uv[0], 0.05), 'adjacent panels should touch seamlessly in UV');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
