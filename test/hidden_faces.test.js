/**
 * Unit tests for hidden face detection (OBB containment + hemisphere ray occlusion).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ALL_FACES = ['north', 'south', 'east', 'west', 'up', 'down'];

function loadHiddenFacesMath() {
  const TriCube = {};
  const sandbox = { TriCube, console, Math };
  for (const [rel, reg] of [
    ['src/math/vec3.js', 'registerVec3(TriCube);'],
    ['src/math/pivot_transfer.js', 'registerPivotTransfer(TriCube);'],
    ['src/math/panel_join.js', 'registerPanelJoin(TriCube);'],
    ['src/math/hidden_faces.js', 'registerHiddenFaces(TriCube);'],
  ]) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code + '\n' + reg, sandbox);
  }
  return TriCube;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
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

function makeCubeDesc(id, verts, opaqueOccluder = true, enabledFaces = ALL_FACES) {
  return { id, verts, opaqueOccluder, enabledFaces };
}

function run() {
  const TriCube = loadHiddenFacesMath();
  let passed = 0;

  function test(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  }

  console.log('hidden_faces');

  test('two flush cubes remove only the 2 touching interior faces', () => {
    const a = makeCubeDesc('a', boxVerts([0, 0, 0], [4, 4, 4]));
    const b = makeCubeDesc('b', boxVerts([4, 0, 0], [8, 4, 4]));
    const hidden = TriCube.findHiddenFaces([a, b]);
    const keys = hidden.map((h) => `${h.id}:${h.faceKey}`).sort();
    assert(
      keys.length === 2 && keys[0] === 'a:east' && keys[1] === 'b:west',
      `expected [a:east, b:west], got ${JSON.stringify(keys)}`
    );
  });

  test('smaller cube touching larger cube hides only the smaller face, keeps larger partially visible face', () => {
    const big = makeCubeDesc('big', boxVerts([0, 0, 0], [4, 4, 4]));
    const small = makeCubeDesc('small', boxVerts([4, 0, 0], [6, 2, 4]));
    const hidden = TriCube.findHiddenFaces([big, small]);
    const keys = hidden.map((h) => `${h.id}:${h.faceKey}`);
    assert(keys.length === 1 && keys[0] === 'small:west', `expected [small:west], got ${JSON.stringify(keys)}`);
  });

  test('face covered jointly by two flush cubes is detected as hidden', () => {
    const big = makeCubeDesc('big', boxVerts([0, 0, 0], [4, 4, 4]));
    const bot = makeCubeDesc('bot', boxVerts([4, 0, 0], [6, 2, 4]));
    const top = makeCubeDesc('top', boxVerts([4, 2, 0], [6, 4, 4]));
    const hidden = TriCube.findHiddenFaces([big, bot, top]);
    const keys = new Set(hidden.map((h) => `${h.id}:${h.faceKey}`));
    assert(keys.has('big:east'), 'big:east should be hidden by bot+top together');
    assert(keys.has('bot:west') && keys.has('top:west'), 'bot:west and top:west hidden by big');
    assert(keys.has('bot:up') && keys.has('top:down'), 'touching face between bot and top hidden');
    assert(!keys.has('big:west') && !keys.has('big:up'), 'exterior faces must stay visible');
  });

  test('rotated cube with one end tucked inside a solid panel hides only the buried end cap', () => {
    // Solid wall X in [4..10], Y in [0..6], Z in [-4..4]
    const wall = makeCubeDesc('wall', boxVerts([4, 0, -4], [10, 6, 4]));
    // Rotated bar: from [0, 2, -1] to [6, 4, 1], rotated 25 deg around Y at [0, 3, 0]
    // Its east end (+X) lands deep inside wall, while west end sticks out into X=0
    const bar = makeCubeDesc('bar', rotatedBoxVerts(TriCube, [0, 2, -1], [6, 4, 1], [0, 3, 0], [0, 25, 0]));
    const hidden = TriCube.findHiddenFaces([wall, bar]);
    const barHidden = hidden.filter((h) => h.id === 'bar').map((h) => h.faceKey);
    assert(barHidden.length === 1 && barHidden[0] === 'east', `expected bar:east hidden, got ${JSON.stringify(barHidden)}`);
  });

  test('cube sealed completely inside a hollow 6-wall opaque room has all 6 faces hidden', () => {
    const walls = [
      makeCubeDesc('floor', boxVerts([0, 0, 0], [10, 1, 10])),
      makeCubeDesc('ceil', boxVerts([0, 9, 0], [10, 10, 10])),
      makeCubeDesc('west', boxVerts([0, 0, 0], [1, 10, 10])),
      makeCubeDesc('east', boxVerts([9, 0, 0], [10, 10, 10])),
      makeCubeDesc('north', boxVerts([0, 0, 0], [10, 10, 1])),
      makeCubeDesc('south', boxVerts([0, 0, 9], [10, 10, 10])),
    ];
    // Floating cube in the middle of the sealed room (not touching any wall!)
    const inside = makeCubeDesc('inside', boxVerts([4, 4, 4], [6, 6, 6]));
    const hidden = TriCube.findHiddenFaces([...walls, inside]);
    const insideHidden = hidden.filter((h) => h.id === 'inside').map((h) => h.faceKey);
    assert(insideHidden.length === 6, `expected all 6 faces of sealed inside cube hidden, got ${insideHidden.length}`);
  });

  test('transparent window wall lets interior cube remain visible', () => {
    const walls = [
      makeCubeDesc('floor', boxVerts([0, 0, 0], [10, 1, 10])),
      makeCubeDesc('ceil', boxVerts([0, 9, 0], [10, 10, 10])),
      makeCubeDesc('west', boxVerts([0, 0, 0], [1, 10, 10])),
      makeCubeDesc('east', boxVerts([9, 0, 0], [10, 10, 10])),
      makeCubeDesc('windshield', boxVerts([0, 0, 0], [10, 10, 1]), false), // transparent glass!
      makeCubeDesc('south', boxVerts([0, 0, 9], [10, 10, 10])),
    ];
    const dashboard = makeCubeDesc('dashboard', boxVerts([4, 4, 4], [6, 6, 6]));
    const hidden = TriCube.findHiddenFaces([...walls, dashboard]);
    const dashHidden = new Set(hidden.filter((h) => h.id === 'dashboard').map((h) => h.faceKey));
    assert(!dashHidden.has('north'), 'dashboard north face visible through transparent windshield must NOT be removed');
    assert(!dashHidden.has('up'), 'dashboard top face visible at angle through windshield must NOT be removed');
  });

  test('zero-depth flat plane removes its 4 zero-area edge faces and does not occlude geometry behind it', () => {
    const plane = makeCubeDesc('plane', boxVerts([0, 0, 0], [4, 4, 0]), false);
    const behind = makeCubeDesc('behind', boxVerts([0, 0, 0], [4, 4, 4]), true);
    const hidden = TriCube.findHiddenFaces([plane, behind]);
    const planeHidden = hidden.filter((h) => h.id === 'plane').map((h) => h.faceKey).sort();
    const behindHidden = hidden.filter((h) => h.id === 'behind').map((h) => h.faceKey);
    assert(planeHidden.includes('east') && planeHidden.includes('west') && planeHidden.includes('up') && planeHidden.includes('down'), `expected 4 zero-area edges hidden, got ${planeHidden}`);
    assert(!planeHidden.includes('north'), 'exterior north face of plane stays visible');
    assert(behindHidden.length === 0, `zero-depth plane must not hide cube behind it, got ${behindHidden}`);
  });

  test('keeps long face when only a thin 0.25-unit sliver at the edge is visible', () => {
    const big = makeCubeDesc('big', boxVerts([0, 0, 0], [16, 4, 4]));
    const cover = makeCubeDesc('cover', boxVerts([0.25, 0, 4], [16, 4, 8]));
    const hidden = TriCube.findHiddenFaces([big, cover]);
    const bigHidden = hidden.filter((h) => h.id === 'big').map((h) => h.faceKey);
    const coverHidden = hidden.filter((h) => h.id === 'cover').map((h) => h.faceKey);
    assert(!bigHidden.includes('south'), 'big:south has an exposed 0.25-unit sliver and must stay visible');
    assert(coverHidden.includes('north'), 'cover:north is 100% covered by big and should be removed');
  });

  test('keeps long face when only a narrow 0.6-unit gap in the middle is exposed between two covers', () => {
    const big = makeCubeDesc('big', boxVerts([0, 0, 0], [16, 4, 4]));
    const left = makeCubeDesc('left', boxVerts([0, 0, 4], [6.5, 4, 8]));
    const right = makeCubeDesc('right', boxVerts([7.1, 0, 4], [16, 4, 8]));
    const hidden = TriCube.findHiddenFaces([big, left, right]);
    const bigHidden = hidden.filter((h) => h.id === 'big').map((h) => h.faceKey);
    assert(!bigHidden.includes('south'), 'big:south has an exposed 0.6-unit gap and must stay visible');
  });

  test('keeps interior face visible through a narrow recessed intake opening', () => {
    // 10x10x10 room with a small 1.5x1.5 intake opening in the north wall (Z=0..1)
    const walls = [
      makeCubeDesc('floor', boxVerts([0, 0, 0], [10, 1, 10])),
      makeCubeDesc('ceil', boxVerts([0, 9, 0], [10, 10, 10])),
      makeCubeDesc('west', boxVerts([0, 0, 0], [1, 10, 10])),
      makeCubeDesc('east', boxVerts([9, 0, 0], [10, 10, 10])),
      makeCubeDesc('south', boxVerts([0, 0, 9], [10, 10, 10])),
      // North wall with a 1.5x1.5 hole at X in [4.25..5.75], Y in [4.25..5.75]
      makeCubeDesc('n_left', boxVerts([0, 0, 0], [4.25, 10, 1])),
      makeCubeDesc('n_right', boxVerts([5.75, 0, 0], [10, 10, 1])),
      makeCubeDesc('n_bot', boxVerts([4.25, 0, 0], [5.75, 4.25, 1])),
      makeCubeDesc('n_top', boxVerts([4.25, 5.75, 0], [5.75, 10, 1])),
    ];
    const radiator = makeCubeDesc('radiator', boxVerts([4, 4, 5], [6, 6, 7]));
    const hidden = TriCube.findHiddenFaces([...walls, radiator]);
    const radHidden = new Set(hidden.filter((h) => h.id === 'radiator').map((h) => h.faceKey));
    assert(!radHidden.has('north'), 'radiator:north visible through recessed intake hole must NOT be removed');
  });

  console.log(`\n${passed} passed`);
}

try {
  run();
} catch (err) {
  console.error('\nFAILED:', err.message);
  process.exit(1);
}
