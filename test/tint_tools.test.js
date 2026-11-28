/**
 * Unit tests for Tint Index (tintindex: 0 / clear -1) cube & face actions (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function makeCube(name, uuid, hiddenFaces = []) {
  const faces = {};
  for (const key of ['north', 'south', 'east', 'west', 'up', 'down']) {
    const hidden = hiddenFaces.includes(key);
    faces[key] = {
      enabled: !hidden,
      texture: hidden ? null : 'tex-1',
      tint: -1,
      extend(patch) {
        Object.assign(this, patch);
      },
    };
  }
  return { name, uuid, faces };
}

function run() {
  const TriCube = { FACE_KEYS: ['north', 'south', 'east', 'west', 'up', 'down'] };
  let undoInits = 0;
  let undoFinishes = 0;
  let lastViewAspects = null;

  const sandbox = {
    TriCube,
    Undo: {
      initEdit() {
        undoInits++;
      },
      finishEdit() {
        undoFinishes++;
      },
    },
    Canvas: {
      updateView(opts) {
        lastViewAspects = opts?.element_aspects || null;
      },
    },
    UVEditor: { loadData() {}, displayUV() {} },
    TickUpdates: {},
    console,
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(ROOT, 'src/blockbench/tint_tools.js'), 'utf8') +
      '\nregisterTintTools(TriCube);',
    sandbox
  );

  let passed = 0;
  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('tint_tools');

  test('sets tintindex 0 on all active faces of selected cubes while skipping removed null-texture faces', () => {
    const c1 = makeCube('hood', 'u1', ['down']);
    const c2 = makeCube('fender', 'u2', []);
    const res = TriCube.applyTintToCubes([c1, c2], 0, { useUndo: true });
    assert(res.changedFaces === 11 && res.affectedCubes === 2, `got ${JSON.stringify(res)}`);
    assert(c1.faces.up.tint === 0 && c1.faces.north.tint === 0, 'active faces should have tint 0');
    assert(c1.faces.down.tint === -1, 'removed/null-texture face should remain untouched');
    assert(undoInits === 1 && undoFinishes === 1, 'should wrap in single Undo edit');
    assert(lastViewAspects && !lastViewAspects.faces, 'must not trigger faces aspect that restores null textures');
  });

  test('clears tintindex back to -1 on selected cubes', () => {
    const c1 = makeCube('hood', 'u1', ['down']);
    TriCube.applyTintToCubes([c1], 0, { useUndo: false });
    const res = TriCube.applyTintToCubes([c1], -1, { useUndo: true });
    assert(res.changedFaces === 5, `expected 5 cleared, got ${res.changedFaces}`);
    for (const key of TriCube.FACE_KEYS) {
      assert(c1.faces[key].tint === -1, `${key} should be -1`);
    }
  });

  test('sets and clears tintindex precisely on individual selected faces without touching sibling faces', () => {
    const c1 = makeCube('bumper', 'u3', []);
    const resSet = TriCube.applyTintToFaceItems(
      [
        { cube: c1, faceKey: 'north', face: c1.faces.north },
        { cube: c1, faceKey: 'up', face: c1.faces.up },
      ],
      0,
      { useUndo: true }
    );
    assert(resSet.changedFaces === 2, `expected 2 faces set, got ${resSet.changedFaces}`);
    assert(c1.faces.north.tint === 0 && c1.faces.up.tint === 0, 'selected faces tinted');
    assert(c1.faces.south.tint === -1 && c1.faces.east.tint === -1, 'unselected faces untouched');

    const resClear = TriCube.applyTintToFaceItems(
      [{ cube: c1, faceKey: 'up', face: c1.faces.up }],
      -1,
      { useUndo: true }
    );
    assert(resClear.changedFaces === 1, 'expected 1 face cleared');
    assert(c1.faces.north.tint === 0 && c1.faces.up.tint === -1, 'only up cleared, north kept');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
