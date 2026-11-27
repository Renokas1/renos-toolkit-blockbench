/**
 * Unit tests for Panel Join (Miter & Bevel) math (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadPanelJoinMath() {
  const TriCube = {};
  const sandbox = { TriCube, console, Math, THREE: undefined };
  const files = [
    ['src/math/vec3.js', 'registerVec3(TriCube);'],
    ['src/math/pivot_transfer.js', 'registerPivotTransfer(TriCube);'],
    ['src/math/cube_from_points.js', 'registerCubeFromPoints(TriCube);'],
    ['src/math/edge_bridge.js', 'registerEdgeBridge(TriCube);'],
    ['src/math/panel_join.js', 'registerPanelJoin(TriCube);'],
  ];
  for (const [rel, initCall] of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code + '\n' + initCall, sandbox);
  }
  return TriCube;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function approx(a, b, eps = 1e-3) {
  return Math.abs(a - b) <= eps;
}

function boxVerts(from, to) {
  return [
    [to[0], to[1], to[2]],
    [to[0], to[1], from[2]],
    [to[0], from[1], to[2]],
    [to[0], from[1], from[2]],
    [from[0], to[1], from[2]],
    [from[0], to[1], to[2]],
    [from[0], from[1], from[2]],
    [from[0], from[1], to[2]],
  ];
}

function rotatedBoxVerts(TriCube, from, to, origin, rotDeg) {
  return boxVerts(from, to).map((v) =>
    TriCube.add(origin, TriCube.applyEulerDeg(TriCube.sub(v, origin), rotDeg, 'ZYX'))
  );
}

function run() {
  const TriCube = loadPanelJoinMath();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('panel_join');

  test('miter extends two gapped orthogonal bumper & fender panels flush to exact seam', () => {
    // Front bumper: X in [0..6], Y in [0..4], Z in [0..1] (outer face = north at Z=0)
    // Side fender:  X in [9..10], Y in [0..4], Z in [3..12] (outer face = east at X=10)
    // Exact seam of Plane(Z=0) and Plane(X=10) is line X=10, Z=0!
    const panelA = {
      from: [0, 0, 0],
      to: [6, 4, 1],
      verts: boxVerts([0, 0, 0], [6, 4, 1]),
      face: 'north',
    };
    const panelB = {
      from: [9, 0, 3],
      to: [10, 4, 12],
      verts: boxVerts([9, 0, 3], [10, 4, 12]),
      face: 'east',
    };

    const r = TriCube.computePanelJoin(panelA, panelB, { mode: 'miter' });
    assert(r.valid, `expected valid: ${r.error}`);
    assert(approx(r.panelA.newTo[0], 10), `bumper should extend to X=10, got ${r.panelA.newTo}`);
    assert(approx(r.panelA.newFrom[0], 0), `bumper opposite end unchanged: ${r.panelA.newFrom}`);
    assert(approx(r.panelB.newFrom[2], 0), `fender should extend to Z=0, got ${r.panelB.newFrom}`);
    assert(approx(r.panelB.newTo[2], 12), `fender opposite end unchanged: ${r.panelB.newTo}`);
  });

  test('miter trims overlapping panels back cleanly to their intersection seam', () => {
    // Bumper overshoots to X=13; fender overshoots to Z=-2
    const panelA = {
      from: [0, 0, 0],
      to: [13, 4, 1],
      verts: boxVerts([0, 0, 0], [13, 4, 1]),
      face: 'north',
    };
    const panelB = {
      from: [9, 0, -2],
      to: [10, 4, 12],
      verts: boxVerts([9, 0, -2], [10, 4, 12]),
      face: 'east',
    };

    const r = TriCube.computePanelJoin(panelA, panelB, { mode: 'miter' });
    assert(r.valid, `expected valid: ${r.error}`);
    assert(approx(r.panelA.newTo[0], 10), `bumper trimmed to X=10, got ${r.panelA.newTo}`);
    assert(approx(r.panelB.newFrom[2], 0), `fender trimmed to Z=0, got ${r.panelB.newFrom}`);
  });

  test('bevel mode trims both panels back by bevelSize and builds curved corner cubes', () => {
    const panelA = {
      from: [0, 0, 0],
      to: [10, 4, 1],
      verts: boxVerts([0, 0, 0], [10, 4, 1]),
      face: 'north',
    };
    const panelB = {
      from: [9, 0, 0],
      to: [10, 4, 12],
      verts: boxVerts([9, 0, 0], [10, 4, 12]),
      face: 'east',
    };

    const r = TriCube.computePanelJoin(panelA, panelB, {
      mode: 'bevel',
      bevelSize: 3,
      bevelSegments: 3,
      curveMode: 'smooth',
    });
    assert(r.valid, `expected valid: ${r.error}`);
    assert(approx(r.panelA.newTo[0], 7), `bumper trimmed back 3 to X=7, got ${r.panelA.newTo}`);
    assert(approx(r.panelB.newFrom[2], 3), `fender trimmed back 3 to Z=3, got ${r.panelB.newFrom}`);
    assert(r.bevelCubes.length === 3, `expected 3 bevel cubes, got ${r.bevelCubes.length}`);
    assert(r.panelA.ghostCorners.length === 8 && r.panelB.ghostCorners.length === 8, 'expected 8 ghost corners');
  });

  test('miter works on rotated panels (angled hood meeting side fender)', () => {
    // Panel A: rotated -30 deg around Y (angled front corner)
    const fromA = [0, 0, 0];
    const toA = [6, 4, 1];
    const originA = [0, 0, 0];
    const rotA = [0, -30, 0];
    const vertsA = rotatedBoxVerts(TriCube, fromA, toA, originA, rotA);

    // Panel B: side fender at X=10, Z in [4..12]
    const panelA = { from: fromA, to: toA, verts: vertsA, face: 'north' };
    const panelB = {
      from: [9, 0, 4],
      to: [10, 4, 12],
      verts: boxVerts([9, 0, 4], [10, 4, 12]),
      face: 'east',
    };

    const r = TriCube.computePanelJoin(panelA, panelB, { mode: 'miter' });
    assert(r.valid, `expected valid rotated miter: ${r.error}`);
    // Verify Panel A's adjusted outer edge actually lands on X=10 (Plane B)
    assert(approx(r.panelA.edge.a[0], 10, 0.01), `edge.a X should be 10, got ${r.panelA.edge.a}`);
    assert(approx(r.panelA.edge.b[0], 10, 0.01), `edge.b X should be 10, got ${r.panelA.edge.b}`);
    // Verify Panel B's adjusted outer edge lands on Plane A (distance to Plane A == 0)
    const geoA = TriCube.getFaceGeometryFromVerts(vertsA, 'north');
    const distBToPlaneA = Math.abs(TriCube.dot(TriCube.sub(r.panelB.edge.a, geoA.center), geoA.normal));
    assert(approx(distBToPlaneA, 0, 0.01), `panel B edge should lie on plane A, dist=${distBToPlaneA}`);
  });

  test('rejects parallel faces cleanly', () => {
    const panelA = { from: [0, 0, 0], to: [4, 4, 1], verts: boxVerts([0, 0, 0], [4, 4, 1]), face: 'north' };
    const panelB = { from: [0, 0, 5], to: [4, 4, 6], verts: boxVerts([0, 0, 5], [4, 4, 6]), face: 'north' };
    const r = TriCube.computePanelJoin(panelA, panelB, { mode: 'miter' });
    assert(!r.valid, 'expected parallel faces to be rejected');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
