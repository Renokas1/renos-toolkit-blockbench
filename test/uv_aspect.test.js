/**
 * Unit tests for Lock UV Aspect Ratio math and Cube UV hook integration (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function approx(a, b, eps = 1e-4) {
  return Math.abs(a - b) <= eps;
}

function run() {
  const TriCube = {};
  const sandbox = { TriCube, console, Math };
  vm.runInNewContext(
    fs.readFileSync(path.join(ROOT, 'src/math/uv_aspect.js'), 'utf8') + '\nregisterUvAspect(TriCube);',
    sandbox
  );

  let passed = 0;
  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('uv_aspect');

  test('scales Y proportionally when X changes', () => {
    const anchor = [2, 4, 6, 6]; // w=4, h=2 (ratio 2:1)
    const afterX = [2, 4, 10, 6]; // user changed w -> 8
    const out = TriCube.applyProportionalUvResize(afterX, anchor, 'x');
    assert(approx(out[2] - out[0], 8) && approx(out[3] - out[1], 4), `got ${out}`);
    assert(approx(out[0], 2) && approx(out[1], 4), 'origin u1/v1 stays anchored');
  });

  test('scales X proportionally when Y changes', () => {
    const anchor = [1, 1, 7, 4]; // w=6, h=3 (ratio 2:1)
    const afterY = [1, 1, 7, 2.5]; // user changed h -> 1.5
    const out = TriCube.applyProportionalUvResize(afterY, anchor, 'y');
    assert(approx(out[2] - out[0], 3) && approx(out[3] - out[1], 1.5), `got ${out}`);
  });

  test('preserves flipped UV sign without inverting the other axis', () => {
    const anchor = [6, 4, 2, 2]; // w=-4, h=-2
    const afterX = [6, 4, -2, 2]; // w=-8
    const out = TriCube.applyProportionalUvResize(afterX, anchor, 'x');
    assert(approx(out[2] - out[0], -8) && approx(out[3] - out[1], -4), `got ${out}`);

    // Flipping X from +4 to -4 keeps Y positive instead of flipping upside down
    const anchorPos = [0, 0, 4, 2];
    const flippedX = [0, 0, -4, 2];
    const outFlip = TriCube.applyProportionalUvResize(flippedX, anchorPos, 'x');
    assert(approx(outFlip[3] - outFlip[1], 2), `expected Y=+2, got ${outFlip}`);
  });

  test('hooks Cube.preview_controller.updateUV for X/Y resize, ignores UV moves, 3D resizes, and Undo', () => {
    const TriCubeUi = { FACE_KEYS: ['north', 'south', 'east', 'west', 'up', 'down'] };

    const cube = {
      from: [0, 0, 0],
      to: [4, 2, 1],
      faces: {
        north: { uv: [2, 2, 6, 4] }, // w=4, h=2
        south: { uv: [0, 0, 16, 16] },
      },
    };

    const listeners = {};
    const emit = (name) => (listeners[name] || []).forEach((fn) => fn());

    const MockCube = {
      all: [cube],
      selected: [cube],
      preview_controller: {
        updateUV() {},
      },
    };

    const mainUvToolbar = {
      id: 'main_uv',
      children: [],
      add(item) {
        this.children.push(item);
      },
      remove(item) {
        const i = this.children.indexOf(item);
        if (i !== -1) this.children.splice(i, 1);
      },
    };

    class MockToggle {
      constructor(id, opts) {
        this.id = id;
        this.opts = opts;
        this.icon = opts.icon;
        this.value = !!opts.default;
      }
      set(v) {
        this.value = !!v;
        this.opts.onChange?.(this.value);
      }
      setIcon(icon) {
        this.icon = icon;
      }
      delete() {}
    }

    let uvPanelLoads = 0;
    const MockUndo = {
      undo() {
        // Simulate Undo reverting only X from an unlocked edit earlier
        cube.faces.north.uv = [2, 2, 7, 4];
        MockCube.preview_controller.updateUV(cube);
      },
      redo() {},
    };

    const uiSandbox = {
      TriCube: TriCubeUi,
      Cube: MockCube,
      Toggle: MockToggle,
      Toolbars: { main_uv: mainUvToolbar },
      BarItems: {},
      Canvas: { updateUV() {} },
      UVEditor: {
        loadData() {
          uvPanelLoads++;
        },
        displayUV() {},
      },
      TickUpdates: {},
      Undo: MockUndo,
      Blockbench: {
        on(ev, fn) {
          (listeners[ev] = listeners[ev] || []).push(fn);
        },
        removeListener(ev, fn) {
          if (listeners[ev]) listeners[ev] = listeners[ev].filter((f) => f !== fn);
        },
        setStatusBarText() {},
      },
      console,
      Math,
    };

    for (const [rel, reg] of [
      ['src/math/uv_aspect.js', 'registerUvAspect(TriCube);'],
      ['src/blockbench/uv_aspect_lock.js', 'registerUvAspectLock(TriCube);'],
    ]) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      vm.runInNewContext(code + '\n' + reg, uiSandbox);
    }

    const toggle = TriCubeUi.registerUvAspectLockUi();
    assert(mainUvToolbar.children.includes(toggle), 'toggle added to UV toolbar');

    // Unlocked: changing X does not touch Y
    cube.faces.north.uv[2] = 10; // w=8
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 2), 'Y unchanged while unlocked');

    // Reset to 4x2 and lock aspect ratio
    cube.faces.north.uv = [2, 2, 6, 4];
    toggle.set(true);
    assert(toggle.icon === 'lock', 'icon switches to lock');

    // Drag Size X: 4 -> 0 -> 6 (must keep original 4:2 ratio across 0!)
    emit('init_edit');
    cube.faces.north.uv[2] = 2; // w=0
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 0), 'Y scaled to 0');

    cube.faces.north.uv[2] = 8; // w=6
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 3), 'Y scaled to 3');
    emit('finish_edit');
    emit('finished_edit');
    assert(uvPanelLoads >= 2, 'UV panel refreshed live');

    // Change Size Y: 3 -> 5 => X should scale 6 -> 10
    emit('init_edit');
    cube.faces.north.uv[3] = 7; // h=5
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[2] - cube.faces.north.uv[0], 10), 'X scaled to 10');
    emit('finish_edit');
    emit('finished_edit');

    // Moving UV position (translating both u1 and u2 by +3) must NOT alter size
    cube.faces.north.uv = [5, 2, 15, 7]; // still 10x5
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[2] - cube.faces.north.uv[0], 10) && approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 5), 'move untouched');

    // 3D cube resize (bounds change) with Auto-UV must NOT trigger UV aspect lock
    cube.to[0] = 8;
    cube.faces.north.uv[2] = 13; // w changed to 8 due to 3D resize
    MockCube.preview_controller.updateUV(cube);
    assert(approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 5), '3D resize Auto-UV untouched');

    // Undo must NOT trigger UV aspect lock
    MockUndo.undo();
    assert(approx(cube.faces.north.uv[2] - cube.faces.north.uv[0], 5) && approx(cube.faces.north.uv[3] - cube.faces.north.uv[1], 2), 'Undo untouched');

    // Unload cleanly restores everything
    TriCubeUi.unregisterUvAspectLockUi();
    assert(!mainUvToolbar.children.includes(toggle), 'toggle removed on unload');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
