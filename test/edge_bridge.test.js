/**
 * Unit tests for Edge Bridge / Loft math (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadEdgeBridgeMath() {
  const TriCube = {};
  const sandbox = { TriCube, console, Math, THREE: undefined };
  const files = [
    ['src/math/vec3.js', 'registerVec3(TriCube);'],
    ['src/math/cube_from_points.js', 'registerCubeFromPoints(TriCube);'],
    ['src/math/edge_bridge.js', 'registerEdgeBridge(TriCube);'],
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

function run() {
  const TriCube = loadEdgeBridgeMath();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('edge_bridge');

  test('1-segment flat bridge connects two parallel edges flush', () => {
    const edgeA = { a: [0, 0, 0], b: [0, 4, 0], tangent: [1, 0, 0], normal: [0, 0, -1] };
    const edgeB = { a: [6, 0, 0], b: [6, 4, 0], tangent: [-1, 0, 0], normal: [0, 0, -1] };
    const r = TriCube.computeEdgeBridge(edgeA, edgeB, { segments: 1, depth: 1 });
    assert(r.valid, `expected valid: ${r.error}`);
    assert(r.cubes.length === 1, `expected 1 cube, got ${r.cubes.length}`);
    assert(approx(r.cubes[0].sizes[0], 6) && approx(r.cubes[0].sizes[1], 4) && approx(r.cubes[0].sizes[2], 1), `sizes ${r.cubes[0].sizes}`);
  });

  test('auto-aligns reversed edge endpoints without bowtie twist', () => {
    const edgeA = { a: [0, 0, 0], b: [0, 4, 0] };
    const edgeB = { a: [4, 4, 0], b: [4, 0, 0] }; // reversed order
    const aligned = TriCube.alignEdgePair(edgeA, edgeB, false);
    assert(aligned.swapped, 'expected auto-swap');
    assert(approx(aligned.b0[1], 0) && approx(aligned.b1[1], 4), `aligned b0=${aligned.b0} b1=${aligned.b1}`);

    const flipped = TriCube.alignEdgePair(edgeA, edgeB, true);
    assert(!flipped.swapped, 'expected manual flip override');
  });

  test('smooth 90-degree bumper corner arc follows circular radius accurately', () => {
    // Radius R = 4 quarter circle in XZ plane centered at (0, y, 0):
    // Edge A at (0, y, -4) heading +X; Edge B at (4, y, 0) heading -Z (arrival +Z)
    const R = 4;
    const edgeA = { a: [0, 0, -R], b: [0, 5, -R], tangent: [1, 0, 0], normal: [0, 0, -1] };
    const edgeB = { a: [R, 0, 0], b: [R, 5, 0], tangent: [0, 0, -1], normal: [1, 0, 0] };

    const r = TriCube.computeEdgeBridge(edgeA, edgeB, { segments: 4, curveMode: 'smooth', depth: 1 });
    assert(r.valid && r.usedSmoothCurve, 'expected smooth curved loft');
    assert(r.cubes.length === 4, `expected 4 cubes, got ${r.cubes.length}`);

    // Midpoint rail0[2] should lie on circle of radius R around (0, 0, 0)
    const mid = r.rail0[2];
    const distFromCenter = Math.hypot(mid[0], mid[2]);
    assert(approx(distFromCenter, R, 0.02), `expected radius ~${R}, got ${distFromCenter} at ${mid}`);
    assert(mid[0] > 0 && mid[2] < 0, `expected midpoint in +X/-Z quadrant, got ${mid}`);
  });

  test('smooth 180-degree wheel arch traces semicircle', () => {
    const R = 5;
    const edgeA = { a: [-R, 0, 0], b: [-R, 0, 2], tangent: [0, 1, 0], normal: [-1, 0, 0] };
    const edgeB = { a: [R, 0, 0], b: [R, 0, 2], tangent: [0, 1, 0], normal: [1, 0, 0] };

    const r = TriCube.computeEdgeBridge(edgeA, edgeB, { segments: 6, curveMode: 'smooth', depth: 1 });
    assert(r.valid && r.cubes.length === 6, 'expected 6 arch segments');
    const apex = r.rail0[3];
    assert(approx(apex[0], 0, 0.05) && approx(apex[1], R, 0.05), `expected apex (0, ${R}), got ${apex}`);
  });

  test('linear mode ignores tangents and places intermediate rail points on straight line', () => {
    const edgeA = { a: [0, 0, -4], b: [0, 4, -4], tangent: [1, 0, 0], normal: [0, 0, -1] };
    const edgeB = { a: [4, 0, 0], b: [4, 4, 0], tangent: [0, 0, -1], normal: [1, 0, 0] };

    const r = TriCube.computeEdgeBridge(edgeA, edgeB, { segments: 2, curveMode: 'linear', depth: 1 });
    assert(r.valid && !r.usedSmoothCurve, 'expected linear loft');
    const mid = r.rail0[1];
    assert(approx(mid[0], 2) && approx(mid[2], -2), `expected linear midpoint (2,0,-2), got ${mid}`);
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
