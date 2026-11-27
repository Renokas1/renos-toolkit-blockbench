/**
 * Unit tests for triangle_from_points math (no Blockbench required).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadTriCubeMath() {
  const TriCube = {};
  const files = [
    'src/math/vec3.js',
    'src/math/cube_from_points.js',
    'src/math/triangle_from_points.js',
  ];
  const sandbox = { TriCube, console, Math, THREE: undefined };
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    let register = 'registerCubeFromPoints(TriCube);';
    if (rel.includes('vec3')) register = 'registerVec3(TriCube);';
    if (rel.includes('triangle')) register = 'registerTriangleFromPoints(TriCube);';
    vm.runInNewContext(code + '\n' + register, sandbox);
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
  const TriCube = loadTriCubeMath();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('triangle_from_points');

  test('right triangle bounding rect and zero depth', () => {
    const r = TriCube.computeTriangleFillFromThreePoints(
      [0, 0, 0],
      [4, 0, 0],
      [0, 3, 0],
      { roundOutput: false }
    );
    assert(r.valid, 'expected valid fill');
    assert(approx(r.sizes[0], 4) && approx(r.sizes[1], 3), `sizes ${r.sizes}`);
    assert(approx(r.sizes[2], 0), `depth ${r.sizes[2]}`);
    assert(r.triangle.length === 3, 'triangle corners');
  });

  test('general triangle uses bbox in plane', () => {
    const r = TriCube.computeTriangleFillFromThreePoints(
      [1, 0, 0],
      [5, 0, 0],
      [3, 2, 0],
      { roundOutput: false }
    );
    assert(r.valid, 'expected valid fill');
    assert(r.sizes[0] >= 3.5 && r.sizes[1] >= 1.5, `sizes ${r.sizes}`);
  });

  test('rejects collinear picks', () => {
    const r = TriCube.computeTriangleFillFromThreePoints(
      [0, 0, 0],
      [2, 0, 0],
      [4, 0, 0],
      { roundOutput: false }
    );
    assert(!r.valid, 'expected invalid');
  });

  test('projects 3D triangle accurately onto south and north face UV coordinates', () => {
    // Box X in [0..4], Y in [0..3], Z = 0
    // South face (+Z) UV corners: TL=(0,3,0), TR=(4,3,0), BR=(4,0,0), BL=(0,0,0)
    const southCorners = [
      [0, 3, 0],
      [4, 3, 0],
      [4, 0, 0],
      [0, 0, 0],
    ];
    // North face (-Z) UV corners: TL=(4,3,0), TR=(0,3,0), BR=(0,0,0), BL=(4,0,0)
    const northCorners = [
      [4, 3, 0],
      [0, 3, 0],
      [0, 0, 0],
      [4, 0, 0],
    ];

    const tri = [
      [0, 0, 0],
      [4, 0, 0],
      [0, 3, 0],
    ];

    const uvSouth = TriCube.projectTriangleToFaceUV(tri, southCorners);
    assert(approx(uvSouth[0][0], 0) && approx(uvSouth[0][1], 1), `south p0 ${uvSouth[0]}`);
    assert(approx(uvSouth[1][0], 1) && approx(uvSouth[1][1], 1), `south p1 ${uvSouth[1]}`);
    assert(approx(uvSouth[2][0], 0) && approx(uvSouth[2][1], 0), `south p2 ${uvSouth[2]}`);

    const uvNorth = TriCube.projectTriangleToFaceUV(tri, northCorners);
    // On north face, X is horizontally mirrored so (0,0,0) is bottom-right (1,1) and (4,0,0) is bottom-left (0,1)
    assert(approx(uvNorth[0][0], 1) && approx(uvNorth[0][1], 1), `north p0 ${uvNorth[0]}`);
    assert(approx(uvNorth[1][0], 0) && approx(uvNorth[1][1], 1), `north p1 ${uvNorth[1]}`);
    assert(approx(uvNorth[2][0], 1) && approx(uvNorth[2][1], 0), `north p2 ${uvNorth[2]}`);
  });

  test('rasterizeTriangleMask fills exact half-area for right triangle and keeps opposite corner transparent', () => {
    const size = 62;
    const uvTri = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    const mask = TriCube.rasterizeTriangleMask(uvTri, size, size, 0.5);
    assert(mask[0] === 1, 'top-left corner should be opaque');
    assert(mask[size - 1] === 1, 'top-right corner should be opaque');
    assert(mask[(size - 1) * size] === 1, 'bottom-left corner should be opaque');
    assert(mask[(size - 1) * size + (size - 1)] === 0, 'bottom-right outside corner should be transparent');

    let filled = 0;
    for (let i = 0; i < mask.length; i++) filled += mask[i];
    const ratio = filled / (size * size);
    assert(ratio > 0.48 && ratio < 0.54, `expected ~50% fill ratio, got ${ratio.toFixed(3)}`);
  });

  test('computeAtlasTileRect computes non-overlapping padded 4-element UVs', () => {
    const t0 = TriCube.computeAtlasTileRect(0, 4, 256, 1, 16, 16);
    const t5 = TriCube.computeAtlasTileRect(5, 4, 256, 1, 16, 16);
    assert(t0.uv.length === 4, 'UV must be 4-element [u1,v1,u2,v2]');
    assert(t0.innerSize === 62 && t0.innerPx === 1 && t0.innerPy === 1, `t0 inner ${JSON.stringify(t0)}`);
    assert(t5.col === 1 && t5.row === 1 && t5.px === 64 && t5.py === 64, `t5 grid ${JSON.stringify(t5)}`);
    assert(t0.uv[2] < t5.uv[0] && t0.uv[3] < t5.uv[1], 'padded tiles must not overlap in UV space');
  });

  test('computeSourceUvPixelRect stays strictly inside sub-pixel palette swatch without bleeding into adjacent markers', () => {
    // 16x16 texture, face UV is a tiny 0.25x0.25 swatch inside pixel (2, 3), surrounded by unused markers
    const rect = TriCube.computeSourceUvPixelRect([2.1, 3.1, 2.35, 3.35], 16, 16, 16, 16);
    assert(rect.x === 2 && rect.y === 3 && rect.width === 1 && rect.height === 1, `sub-pixel rect ${JSON.stringify(rect)}`);

    // Flipped UV [6, 8, 4, 6] on a 64x64 texture (uvW=16 -> 4px per UV unit) => x=[16..24), y=[24..32)
    const flipped = TriCube.computeSourceUvPixelRect([6, 8, 4, 6], 16, 16, 64, 64);
    assert(
      flipped.x === 16 && flipped.y === 24 && flipped.width === 8 && flipped.height === 8 && flipped.flipX && flipped.flipY,
      `flipped rect ${JSON.stringify(flipped)}`
    );

    // Resampling 1x1 blue swatch produces solid blue across entire output
    const blue1x1 = new Uint8ClampedArray([27, 76, 163, 255]);
    const sampled = TriCube.resampleUvPixels(blue1x1, 1, 1, 8, 8);
    for (let i = 0; i < sampled.length; i += 4) {
      assert(
        sampled[i] === 27 && sampled[i + 1] === 76 && sampled[i + 2] === 163 && sampled[i + 3] === 255,
        'expected pure sampled swatch color everywhere'
      );
    }
  });

  test('getTileIndexFromFaceUv round-trips every tile 0..15 cleanly', () => {
    for (let idx = 0; idx < 16; idx++) {
      const rect = TriCube.computeAtlasTileRect(idx, 4, 256, 1, 16, 16);
      const mapped = TriCube.getTileIndexFromFaceUv(rect.uv, 16, 16, 4);
      assert(mapped === idx, `tile ${idx} mapped back to ${mapped}`);
    }
  });

  test('reconcileTriFillAtlases frees deleted tile, preserves duplicated tile, and restores on undo', () => {
    const TriCubeUv = {};

    // Minimal in-memory 256x256 pixel buffer simulating HTMLCanvasElement/2D context
    function createMockCanvas(w, h) {
      const buf = new Uint8ClampedArray(w * h * 4);
      const ctx = {
        getImageData(x, y, rw, rh) {
          const data = new Uint8ClampedArray(rw * rh * 4);
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const src = ((y + j) * w + (x + i)) * 4;
              const dst = (j * rw + i) * 4;
              data[dst] = buf[src];
              data[dst + 1] = buf[src + 1];
              data[dst + 2] = buf[src + 2];
              data[dst + 3] = buf[src + 3];
            }
          }
          return { data, width: rw, height: rh };
        },
        putImageData(imgData, x, y) {
          const { data, width: rw, height: rh } = imgData;
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const src = (j * rw + i) * 4;
              const dst = ((y + j) * w + (x + i)) * 4;
              buf[dst] = data[src];
              buf[dst + 1] = data[src + 1];
              buf[dst + 2] = data[src + 2];
              buf[dst + 3] = data[src + 3];
            }
          }
        },
        clearRect(x, y, rw, rh) {
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const dst = ((y + j) * w + (x + i)) * 4;
              buf[dst] = 0;
              buf[dst + 1] = 0;
              buf[dst + 2] = 0;
              buf[dst + 3] = 0;
            }
          }
        },
      };
      return { width: w, height: h, getContext: () => ctx, _buf: buf };
    }

    const atlasCanvas = createMockCanvas(256, 256);
    const atlasTex = {
      uuid: 'atlas-uuid-1',
      name: 'tri_fill_atlas.png',
      canvas: atlasCanvas,
      getUVWidth: () => 16,
      getUVHeight: () => 16,
      edit(cb) {
        cb(this.canvas);
      },
    };

    // Paint opaque pixel in tile 0 (col 0, row 0) and tile 1 (col 1, row 0)
    const setPx = (x, y, r, g, b, a) => {
      const o = (y * 256 + x) * 4;
      atlasCanvas._buf[o] = r;
      atlasCanvas._buf[o + 1] = g;
      atlasCanvas._buf[o + 2] = b;
      atlasCanvas._buf[o + 3] = a;
    };
    setPx(10, 10, 30, 80, 180, 255); // tile 0
    setPx(74, 10, 200, 50, 50, 255); // tile 1

    const tile0Uv = TriCube.computeAtlasTileRect(0, 4, 256, 1, 16, 16).uv;
    const tile1Uv = TriCube.computeAtlasTileRect(1, 4, 256, 1, 16, 16).uv;

    const makeCube = (uv) => ({
      faces: {
        south: { texture: atlasTex.uuid, uv, getTexture: () => atlasTex },
        north: { texture: null },
        east: { texture: null },
        west: { texture: null },
        up: { texture: null },
        down: { texture: null },
      },
    });

    const c0 = makeCube(tile0Uv);
    const c1a = makeCube(tile1Uv);
    const c1b = makeCube(tile1Uv); // duplicate sharing tile 1

    const MockCube = { all: [c0, c1a, c1b] };
    const MockTexture = { all: [atlasTex] };

    const uvSandbox = {
      TriCube: TriCubeUv,
      Cube: MockCube,
      Texture: MockTexture,
      Project: { texture_width: 16, texture_height: 16 },
      document: { createElement: () => createMockCanvas(256, 256) },
      console,
      Math,
    };

    for (const [rel, reg] of [
      ['src/math/vec3.js', 'registerVec3(TriCube);'],
      ['src/math/cube_from_points.js', 'registerCubeFromPoints(TriCube);'],
      ['src/math/triangle_from_points.js', 'registerTriangleFromPoints(TriCube);'],
      ['src/blockbench/copy_uv.js', 'registerCopyUv(TriCube);'],
      ['src/blockbench/tri_fill_uv.js', 'registerTriFillUv(TriCube);'],
    ]) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      vm.runInNewContext(code + '\n' + reg, uvSandbox);
    }

    // Delete c1b (duplicate) -> tile 1 still used by c1a, nothing cleared
    MockCube.all = [c0, c1a];
    let r = TriCubeUv.reconcileTriFillAtlases({ allowClear: true, allowRestore: false });
    assert(r.cleared === 0, `expected 0 cleared while duplicate exists, got ${r.cleared}`);
    assert(atlasCanvas._buf[(10 * 256 + 74) * 4 + 3] === 255, 'tile 1 should stay intact');

    // Delete c0 -> tile 0 should be cleared to transparent and become next free slot
    MockCube.all = [c1a];
    r = TriCubeUv.reconcileTriFillAtlases({ allowClear: true, allowRestore: false });
    assert(r.cleared === 1, `expected 1 cleared, got ${r.cleared}`);
    assert(atlasCanvas._buf[(10 * 256 + 10) * 4 + 3] === 0, 'tile 0 should be transparent');
    assert(TriCubeUv.peekTriFillAtlasSlot().tileIndex === 0, 'tile 0 should now be free to reuse');

    // Undo deletion of c0 -> tile 0 should be restored from backup
    MockCube.all = [c0, c1a];
    r = TriCubeUv.reconcileTriFillAtlases({ allowClear: true, allowRestore: true });
    assert(r.restored === 1, `expected 1 restored on undo, got ${r.restored}`);
    assert(atlasCanvas._buf[(10 * 256 + 10) * 4 + 3] === 255, 'tile 0 pixel should be restored');
    assert(atlasCanvas._buf[(10 * 256 + 10) * 4] === 30, 'tile 0 RGB should match original');
  });

  test('compactTriFillAtlases packs tiles from atlas 2 into open slots on atlas 1, remaps UVs, and removes empty atlas 2', () => {
    const TriCubeUv = {};

    function createMockCanvas(w, h) {
      const buf = new Uint8ClampedArray(w * h * 4);
      const ctx = {
        getImageData(x, y, rw, rh) {
          const data = new Uint8ClampedArray(rw * rh * 4);
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const src = ((y + j) * w + (x + i)) * 4;
              const dst = (j * rw + i) * 4;
              data[dst] = buf[src];
              data[dst + 1] = buf[src + 1];
              data[dst + 2] = buf[src + 2];
              data[dst + 3] = buf[src + 3];
            }
          }
          return { data, width: rw, height: rh };
        },
        putImageData(imgData, x, y) {
          const { data, width: rw, height: rh } = imgData;
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const src = (j * rw + i) * 4;
              const dst = ((y + j) * w + (x + i)) * 4;
              buf[dst] = data[src];
              buf[dst + 1] = data[src + 1];
              buf[dst + 2] = data[src + 2];
              buf[dst + 3] = data[src + 3];
            }
          }
        },
        clearRect(x, y, rw, rh) {
          for (let j = 0; j < rh; j++) {
            for (let i = 0; i < rw; i++) {
              const dst = ((y + j) * w + (x + i)) * 4;
              buf[dst] = 0;
              buf[dst + 1] = 0;
              buf[dst + 2] = 0;
              buf[dst + 3] = 0;
            }
          }
        },
      };
      return { width: w, height: h, getContext: () => ctx, _buf: buf };
    }

    const canvas1 = createMockCanvas(256, 256);
    const canvas2 = createMockCanvas(256, 256);
    const setPx = (canvas, x, y, r, g, b, a) => {
      const o = (y * 256 + x) * 4;
      canvas._buf[o] = r;
      canvas._buf[o + 1] = g;
      canvas._buf[o + 2] = b;
      canvas._buf[o + 3] = a;
    };

    const MockTexture = { all: [] };
    const makeAtlas = (uuid, name, canvas) => ({
      uuid,
      name,
      canvas,
      getUVWidth: () => 16,
      getUVHeight: () => 16,
      edit(cb) {
        cb(this.canvas);
      },
      remove() {
        const i = MockTexture.all.indexOf(this);
        if (i !== -1) MockTexture.all.splice(i, 1);
      },
    });

    const atlas1 = makeAtlas('atlas-1', 'tri_fill_atlas.png', canvas1);
    const atlas2 = makeAtlas('atlas-2', 'tri_fill_atlas_2.png', canvas2);
    MockTexture.all.push(atlas1, atlas2);

    // Atlas 1 has tile 0 occupied, tiles 1..15 open!
    setPx(canvas1, 10, 10, 10, 20, 30, 255);
    // Atlas 2 has tile 0 (green) and tile 3 (orange) used by cubes (with a duplicate sharing tile 0)
    setPx(canvas2, 12, 12, 40, 200, 60, 255);
    setPx(canvas2, 192 + 15, 15, 250, 140, 20, 255);

    const uvTile = (idx) => TriCube.computeAtlasTileRect(idx, 4, 256, 1, 16, 16).uv;
    const makeCube = (atlas, uv) => ({
      faces: {
        south: {
          texture: atlas.uuid,
          uv: uv.slice(),
          getTexture() {
            return MockTexture.all.find((t) => t.uuid === this.texture) || null;
          },
        },
        north: { texture: null },
        east: { texture: null },
        west: { texture: null },
        up: { texture: null },
        down: { texture: null },
      },
    });

    const c1 = makeCube(atlas1, uvTile(0));
    const c2a = makeCube(atlas2, uvTile(0));
    const c2b = makeCube(atlas2, uvTile(0)); // duplicate sharing atlas2 tile 0
    const c2c = makeCube(atlas2, uvTile(3));

    const MockCube = { all: [c1, c2a, c2b, c2c] };
    const uvSandbox = {
      TriCube: TriCubeUv,
      Cube: MockCube,
      Texture: MockTexture,
      Project: { texture_width: 16, texture_height: 16 },
      Undo: { initEdit() {}, finishEdit() {} },
      Canvas: { updateView() {} },
      document: { createElement: () => createMockCanvas(256, 256) },
      console,
      Math,
    };

    for (const [rel, reg] of [
      ['src/math/vec3.js', 'registerVec3(TriCube);'],
      ['src/math/cube_from_points.js', 'registerCubeFromPoints(TriCube);'],
      ['src/math/triangle_from_points.js', 'registerTriangleFromPoints(TriCube);'],
      ['src/blockbench/copy_uv.js', 'registerCopyUv(TriCube);'],
      ['src/blockbench/tri_fill_uv.js', 'registerTriFillUv(TriCube);'],
    ]) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      vm.runInNewContext(code + '\n' + reg, uvSandbox);
    }

    const res = TriCubeUv.compactTriFillAtlases({ useUndo: true });
    assert(res.moved === 2, `expected 2 unique tiles moved, got ${res.moved}`);
    assert(res.removedAtlases === 1, `expected 1 empty atlas removed, got ${res.removedAtlases}`);
    assert(MockTexture.all.length === 1 && MockTexture.all[0] === atlas1, 'only atlas 1 should remain');

    // Both duplicate cubes c2a and c2b should point to atlas 1 tile 1
    assert(c2a.faces.south.texture === atlas1.uuid && c2b.faces.south.texture === atlas1.uuid, 'duplicates remapped to atlas 1');
    assert(TriCube.getTileIndexFromFaceUv(c2a.faces.south.uv, 16, 16, 4) === 1, 'c2a moved to tile 1');
    assert(TriCube.getTileIndexFromFaceUv(c2b.faces.south.uv, 16, 16, 4) === 1, 'c2b shares tile 1');
    // Verify green pixel copied into atlas1 tile 1 (px = 64 + 12 = 76, py = 12)
    assert(canvas1._buf[(12 * 256 + 76) * 4 + 1] === 200, 'tile 0 pixels from atlas 2 copied into atlas 1 tile 1');

    // c2c should point to atlas 1 tile 2 (px = 128 + 15 = 143, py = 15)
    assert(c2c.faces.south.texture === atlas1.uuid, 'c2c remapped to atlas 1');
    assert(TriCube.getTileIndexFromFaceUv(c2c.faces.south.uv, 16, 16, 4) === 2, 'c2c moved to tile 2');
    assert(canvas1._buf[(15 * 256 + 143) * 4] === 250, 'tile 3 pixels from atlas 2 copied into atlas 1 tile 2');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
