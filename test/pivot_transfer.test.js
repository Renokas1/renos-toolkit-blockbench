/**
 * Unit tests for pivot transfer math and pivot raycast snapping (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadPivotModules() {
  const TriCube = {};

  class MockCube {
    constructor(from, to, displayVerts) {
      this.from = from.slice();
      this.to = to.slice();
      this._verts = displayVerts;
      this.visibility = true;
    }
    getGlobalVertexPositions() {
      return this._verts.map((v) => v.slice());
    }
  }
  MockCube.all = [];

  const sandbox = {
    TriCube,
    Cube: MockCube,
    console,
    Math,
    THREE: undefined,
  };

  const files = [
    ['src/math/vec3.js', 'registerVec3(TriCube);'],
    ['src/math/pivot_transfer.js', 'registerPivotTransfer(TriCube);'],
    ['src/snap/pick_snap.js', 'registerPickSnap(TriCube);'],
  ];

  for (const [rel, initCall] of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code + '\n' + initCall, sandbox);
  }

  TriCube.getRaycastHitPoint = (ray) => (ray?.intersects?.[0]?.point ? ray.intersects[0].point.slice() : null);

  return { TriCube, MockCube };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function approx(a, b, eps = 1e-6) {
  return Math.abs(a - b) <= eps;
}

function approxVec3(a, b, eps = 1e-6) {
  return approx(a[0], b[0], eps) && approx(a[1], b[1], eps) && approx(a[2], b[2], eps);
}

function boxCorners(from, to) {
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

function visualCorners(TriCube, from, to, origin, rotationDeg, order = 'ZYX') {
  return boxCorners(from, to).map((v) => {
    const rel = TriCube.sub(v, origin);
    const rot = TriCube.applyEulerDeg(rel, rotationDeg, order);
    return TriCube.add(origin, rot);
  });
}

function run() {
  const { TriCube, MockCube } = loadPivotModules();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('pivot_transfer');

  test('unrotated cube keeps from/to identical and moves origin', () => {
    const r = TriCube.computeTransferredCubeBounds([0, 0, 0], [4, 6, 8], [0, 0, 0], [4, 6, 8], [0, 0, 0]);
    assert(approxVec3(r.origin, [4, 6, 8]), `origin ${r.origin}`);
    assert(approxVec3(r.from, [0, 0, 0]), `from ${r.from}`);
    assert(approxVec3(r.to, [4, 6, 8]), `to ${r.to}`);
  });

  test('90° Z-rotated cube preserves every visual corner when moving pivot to a rotated corner', () => {
    const from = [0, 0, 0];
    const to = [4, 4, 4];
    const oldOrigin = [0, 0, 0];
    const rot = [0, 0, 90];
    const newOrigin = [0, 4, 0]; // visual position of local corner [4, 0, 0]

    const before = visualCorners(TriCube, from, to, oldOrigin, rot, 'ZYX');
    const r = TriCube.computeTransferredCubeBounds(from, to, oldOrigin, newOrigin, rot, 'ZYX');
    const after = visualCorners(TriCube, r.from, r.to, r.origin, rot, 'ZYX');

    assert(approxVec3(r.from, [-4, 4, 0]), `expected from [-4,4,0], got ${r.from}`);
    assert(approxVec3(r.to, [0, 8, 4]), `expected to [0,8,4], got ${r.to}`);
    for (let i = 0; i < 8; i++) {
      assert(approxVec3(before[i], after[i]), `corner ${i} moved: ${before[i]} -> ${after[i]}`);
    }
  });

  test('arbitrary 3-axis rotation preserves all 8 visual corners in ZYX and XYZ orders', () => {
    for (const order of ['ZYX', 'XYZ']) {
      const from = [2, 1, -3];
      const to = [10, 5, 4];
      const oldOrigin = [6, 3, 0.5];
      const rot = [22.5, -35, 45];
      const newOrigin = [-3.25, 11.5, 7.125];

      const before = visualCorners(TriCube, from, to, oldOrigin, rot, order);
      const r = TriCube.computeTransferredCubeBounds(from, to, oldOrigin, newOrigin, rot, order);
      const after = visualCorners(TriCube, r.from, r.to, r.origin, rot, order);

      for (let i = 0; i < 8; i++) {
        assert(approxVec3(before[i], after[i]), `${order} corner ${i} moved: ${before[i]} -> ${after[i]}`);
      }
      const oldSize = TriCube.sub(to, from);
      const newSize = TriCube.sub(r.to, r.from);
      assert(approxVec3(oldSize, newSize), `${order} size changed: ${oldSize} -> ${newSize}`);
    }
  });

  test('cleanPivotVec3 trims floating point noise and normalizes -0 while keeping 1/16 grid', () => {
    const cleaned = TriCube.cleanPivotVec3([-0.0000001, 3.999999999, 0.0625]);
    assert(Object.is(cleaned[0], 0), `expected +0, got ${cleaned[0]}`);
    assert(cleaned[1] === 4, `expected 4, got ${cleaned[1]}`);
    assert(cleaned[2] === 0.0625, `expected 0.0625, got ${cleaned[2]}`);
  });

  test('pivot raycast snapping supports corner, edge (Shift), and raw face (Ctrl) identically', () => {
    const verts = boxCorners([0, 0, 0], [4, 4, 4]);
    const cube = new MockCube([0, 0, 0], [4, 4, 4], verts);
    MockCube.all = [cube];

    // Near corner [4, 4, 0] along top-north edge ([0,4,0] -> [4,4,0])
    const ray = {
      type: 'cube',
      element: cube,
      face: 'up',
      intersects: [{ point: [3.2, 4, 0.15] }],
    };

    const cornerPick = TriCube.pickWorldPointFromRaycastPivot(ray, TriCube.SNAP.CORNER);
    assert(cornerPick && cornerPick.mode === TriCube.SNAP.CORNER, 'expected corner mode');
    assert(approxVec3(cornerPick.point, [4, 4, 0]), `corner point ${cornerPick.point}`);

    const edgePick = TriCube.pickWorldPointFromRaycastPivot(ray, TriCube.SNAP.EDGE);
    assert(edgePick && edgePick.mode === TriCube.SNAP.EDGE, 'expected edge mode');
    assert(approxVec3(edgePick.point, [3.2, 4, 0]), `edge point ${edgePick.point}`);

    const facePick = TriCube.pickWorldPointFromRaycastPivot(ray, TriCube.SNAP.FACE);
    assert(facePick && facePick.mode === TriCube.SNAP.FACE, 'expected face mode');
    assert(approxVec3(facePick.point, [3.2, 4, 0.15]), `face point ${facePick.point}`);

    // Even if Blockbench returns type === 'vertex', Shift/Ctrl still honor edge/face snap
    const vertexRay = {
      type: 'vertex',
      element: cube,
      vertex_index: 1, // [4, 4, 0]
      intersects: [{ point: [3.8, 4, 0.1] }],
    };
    const faceOverride = TriCube.pickWorldPointFromRaycastPivot(vertexRay, TriCube.SNAP.FACE);
    assert(faceOverride.mode === TriCube.SNAP.FACE, 'Ctrl should override vertex hit');
    assert(approxVec3(faceOverride.point, [3.8, 4, 0.1]), `face override ${faceOverride.point}`);
  });

  test('setTargetsPivotToDisplayPoint updates all selected cubes and group origin in Java Block mode even when transferOrigin is a no-op', () => {
    const TriCubeBb = {};
    class FakeVec3 {
      constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
      }
      sub(other) {
        this.x -= other.x;
        this.y -= other.y;
        this.z -= other.z;
        return this;
      }
    }
    const fakeParent = {
      updateWorldMatrix() {},
      worldToLocal(v) {
        // Simulate Java Block -8, 0, -8 offset
        v.x += 8;
        v.z += 8;
        return v;
      },
      localToWorld(v) {
        v.x -= 8;
        v.z -= 8;
        return v;
      },
    };
    class FakeCube {
      constructor(name, from, to, origin, rotation, parent = 'root') {
        this.name = name;
        this.from = from.slice();
        this.to = to.slice();
        this.origin = origin.slice();
        this.rotation = rotation.slice();
        this.parent = parent;
        this.mesh = {
          parent: fakeParent,
          updateWorldMatrix() {},
          getWorldPosition: (out) => {
            out.x = this.origin[0] - 8;
            out.y = this.origin[1];
            out.z = this.origin[2] - 8;
            return out;
          },
        };
      }
      // Simulate no-op transferOrigin to verify fallback works
      transferOrigin() {}
    }
    FakeCube.all = [];
    FakeCube.selected = [];

    class FakeGroup {
      constructor(name, origin, children) {
        this.name = name;
        this.origin = origin.slice();
        this.children = children;
      }
      forEachChild(fn) {
        this.children.forEach(fn);
      }
      transferOrigin() {
        // In Java Block (!bone_rig), group has no mesh so native transferOrigin is a no-op
      }
    }
    FakeGroup.multi_selected = [];

    let lastViewOpts = null;
    let originUpdated = false;
    const bbSandbox = {
      TriCube: TriCubeBb,
      Cube: FakeCube,
      Group: FakeGroup,
      Format: { bone_rig: false, euler_order: 'ZYX' },
      THREE: { Vector3: FakeVec3 },
      Undo: { initEdit() {}, finishEdit() {} },
      Canvas: {
        scene: { position: { x: 0, y: 0, z: 0 } },
        updateView(opts) {
          lastViewOpts = opts;
        },
        updateOrigin() {
          originUpdated = true;
        },
      },
      Preview: { selected: { render() {} } },
      TickUpdates: {},
      console,
      Math,
    };

    for (const [rel, initCall] of [
      ['src/math/vec3.js', 'registerVec3(TriCube);'],
      ['src/math/pivot_transfer.js', 'registerPivotTransfer(TriCube);'],
      ['src/blockbench/scene_space.js', 'registerSceneSpace(TriCube);'],
      ['src/blockbench/pivot.js', 'registerPivot(TriCube);'],
    ]) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      vm.runInNewContext(code + '\n' + initCall, bbSandbox);
    }

    const c1 = new FakeCube('c1', [0, 0, 0], [4, 4, 4], [0, 0, 0], [0, 0, 90]);
    const c2 = new FakeCube('c2', [4, 0, 0], [8, 4, 4], [4, 0, 0], [0, 0, 0]);
    const g1 = new FakeGroup('folder', [0, 0, 0], [c1, c2]);
    c1.parent = g1;
    c2.parent = g1;
    FakeCube.all = [c1, c2];
    FakeCube.selected = [c1, c2];
    FakeGroup.multi_selected = [g1];

    // Target corner in display space = outliner [0, 4, 0] -> display [-8, 4, -8]
    const res = TriCubeBb.setTargetsPivotToDisplayPoint([-8, 4, -8]);
    assert(res.applied, 'expected pivot transfer to apply');
    assert(approxVec3(c1.origin, [0, 4, 0]), `c1 origin ${c1.origin}`);
    assert(approxVec3(c1.from, [-4, 4, 0]), `c1 rotated from ${c1.from}`);
    assert(approxVec3(c2.origin, [0, 4, 0]), `c2 origin ${c2.origin}`);
    assert(approxVec3(g1.origin, [0, 4, 0]), `group origin ${g1.origin}`);
    assert(originUpdated, 'expected Canvas.updateOrigin to run');
    assert(Array.isArray(lastViewOpts.groups) && lastViewOpts.groups.length === 1, 'expected groups in viewOpts');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
