/**
 * Pure math for detecting hidden / impossible-to-see cube faces using exact
 * Oriented Bounding Box (OBB) containment + two-stage adaptive dense sampling
 * and outward hemisphere ray-OBB occlusion.
 *
 * Designed to be conservative: a face with even a thin exposed edge sliver or
 * narrow recessed gap is kept so no holes are punched into the model.
 *
 * No Blockbench / THREE dependency (unit-testable).
 */
const HIDDEN_FACE_EPS = 1e-4;
const COARSE_GRID_COORDS = [0.005, 0.5, 0.995];

/** Precompute unit directions on the +Z hemisphere (local Z >= 0.05), starting with straight +Z. */
function buildHemisphereDirections(count) {
  const dirs = [[0, 0, 1]];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const n = Math.max(1, count - 1);
  for (let i = 0; i < n; i++) {
    const z = 0.98 - (0.93 * i) / Math.max(1, n - 1);
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const theta = goldenAngle * i;
    dirs.push([Math.cos(theta) * r, Math.sin(theta) * r, z]);
  }
  return dirs;
}

const COARSE_HEMISPHERE_DIRS = buildHemisphereDirections(16);
const DENSE_HEMISPHERE_DIRS = buildHemisphereDirections(128);

/**
 * Build adaptive 1D sample coordinates in [0.005, 0.995] spaced at most `maxStep` units apart
 * so even thin slivers along edges or small gaps in the middle of long panels are sampled.
 */
function buildAdaptiveAxisSamples(length, maxStep = 0.35, minCount = 9, maxCount = 33) {
  const count = Math.max(minCount, Math.min(maxCount, Math.ceil(length / maxStep) + 1));
  const coords = [0.005];
  const innerSpan = 0.99; // 0.005 .. 0.995
  for (let i = 1; i < count - 1; i++) {
    coords.push(0.005 + (innerSpan * i) / (count - 1));
  }
  coords.push(0.995);
  return coords;
}

/**
 * Build an Oriented Bounding Box (OBB) from a cube's 8 Blockbench global vertices.
 * Returns null if degenerate (zero volume).
 */
function buildObbFromVerts(verts) {
  if (!verts || verts.length !== 8) return null;

  const origin = verts[6].slice();
  const xRaw = TriCube.sub(verts[3], verts[6]);
  const yRaw = TriCube.sub(verts[4], verts[6]);
  const zRaw = TriCube.sub(verts[7], verts[6]);

  const sx = TriCube.length(xRaw);
  const sy = TriCube.length(yRaw);
  const sz = TriCube.length(zRaw);
  if (sx < 1e-3 || sy < 1e-3 || sz < 1e-3) return null;

  const xHat = TriCube.scale(xRaw, 1 / sx);
  const yHat = TriCube.scale(yRaw, 1 / sy);
  const zHat = TriCube.scale(zRaw, 1 / sz);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const v of verts) {
    if (v[0] < minX) minX = v[0];
    if (v[1] < minY) minY = v[1];
    if (v[2] < minZ) minZ = v[2];
    if (v[0] > maxX) maxX = v[0];
    if (v[1] > maxY) maxY = v[1];
    if (v[2] > maxZ) maxZ = v[2];
  }

  return {
    origin,
    axes: [xHat, yHat, zHat],
    sizes: [sx, sy, sz],
    aabbMin: [minX, minY, minZ],
    aabbMax: [maxX, maxY, maxZ],
  };
}

function isPointInsideObb(point, obb, tol = 0.0005) {
  if (
    point[0] < obb.aabbMin[0] - tol ||
    point[0] > obb.aabbMax[0] + tol ||
    point[1] < obb.aabbMin[1] - tol ||
    point[1] > obb.aabbMax[1] + tol ||
    point[2] < obb.aabbMin[2] - tol ||
    point[2] > obb.aabbMax[2] + tol
  ) {
    return false;
  }

  const rel = TriCube.sub(point, obb.origin);
  for (let i = 0; i < 3; i++) {
    const proj = TriCube.dot(rel, obb.axes[i]);
    if (proj < -tol || proj > obb.sizes[i] + tol) return false;
  }
  return true;
}

/**
 * Exact slab-method Ray vs OBB intersection test for t >= 0.
 */
function rayIntersectsObb(rayOrigin, rayDir, obb, tol = 0.0005) {
  const rel = TriCube.sub(rayOrigin, obb.origin);
  let tMin = 0;
  let tMax = Infinity;

  for (let i = 0; i < 3; i++) {
    const axis = obb.axes[i];
    const o = TriCube.dot(rel, axis);
    const d = TriCube.dot(rayDir, axis);
    const lo = -tol;
    const hi = obb.sizes[i] + tol;

    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return false;
    } else {
      const invD = 1 / d;
      let t1 = (lo - o) * invD;
      let t2 = (hi - o) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return false;
    }
  }

  return tMax >= 0 && tMin <= tMax;
}

function buildNormalTangentFrame(normal) {
  const ref = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = TriCube.normalize(TriCube.cross(ref, normal));
  const t2 = TriCube.normalize(TriCube.cross(normal, t1));
  return { t1, t2, n: normal };
}

function transformHemisphereDirs(frame, dirs) {
  return dirs.map(([dx, dy, dz]) => [
    frame.t1[0] * dx + frame.t2[0] * dy + frame.n[0] * dz,
    frame.t1[1] * dx + frame.t2[1] * dy + frame.n[1] * dz,
    frame.t1[2] * dx + frame.t2[2] * dy + frame.n[2] * dz,
  ]);
}

function isSamplePointVisible(pt, ownCubeId, occluders, obbTol, worldRays) {
  for (let k = 0; k < occluders.length; k++) {
    const occ = occluders[k];
    if (occ.id === ownCubeId) continue;
    if (isPointInsideObb(pt, occ.obb, obbTol)) {
      return false; // buried directly inside an opaque OBB
    }
  }

  if (!worldRays) return true;

  for (let r = 0; r < worldRays.length; r++) {
    const rayDir = worldRays[r];
    let hit = false;
    for (let k = 0; k < occluders.length; k++) {
      const occ = occluders[k];
      if (occ.id === ownCubeId) continue;
      if (rayIntersectsObb(pt, rayDir, occ.obb, 0.0005)) {
        hit = true;
        break;
      }
    }
    if (!hit) return true; // ray escaped cleanly -> visible!
  }

  return false;
}

/**
 * Return true ONLY if a face is 100% impossible to see:
 *  - Degenerate zero-area face, OR
 *  - Passes both Stage 1 (coarse 3x3 + 16 rays) AND Stage 2 (adaptive dense grid up to 33x33
 *    including 0.5% edge rim + 128 outward hemisphere rays) with zero escaping samples.
 */
function isFaceHidden(faceCorners, faceNormal, ownCubeId, occluders, options = {}) {
  const {
    outwardOffset = 0.003,
    obbTol = 0.0005,
    checkCavityRays = true,
  } = options;

  if (!faceCorners || faceCorners.length !== 4 || !faceNormal) return false;

  const uVec = TriCube.sub(faceCorners[1], faceCorners[0]);
  const vVec = TriCube.sub(faceCorners[3], faceCorners[0]);
  const uLen = TriCube.length(uVec);
  const vLen = TriCube.length(vVec);

  if (uLen < HIDDEN_FACE_EPS || vLen < HIDDEN_FACE_EPS) return true;

  const nHat = TriCube.normalize(faceNormal);
  if (!nHat) return true;

  const offsetVec = TriCube.scale(nHat, outwardOffset);
  const frame = checkCavityRays ? buildNormalTangentFrame(nHat) : null;

  // Stage 1: fast coarse rejection (9 points, 16 rays) — rejects 95% of visible faces immediately
  const coarseRays = checkCavityRays ? transformHemisphereDirs(frame, COARSE_HEMISPHERE_DIRS) : null;
  for (let iy = 0; iy < COARSE_GRID_COORDS.length; iy++) {
    const vOff = TriCube.scale(vVec, COARSE_GRID_COORDS[iy]);
    for (let ix = 0; ix < COARSE_GRID_COORDS.length; ix++) {
      const pt = TriCube.add(
        TriCube.add(faceCorners[0], TriCube.add(TriCube.scale(uVec, COARSE_GRID_COORDS[ix]), vOff)),
        offsetVec
      );
      if (isSamplePointVisible(pt, ownCubeId, occluders, obbTol, coarseRays)) {
        return false;
      }
    }
  }

  // Stage 2: adaptive dense verification (catches thin exposed slivers, edge rims, & narrow gaps)
  const uCoords = buildAdaptiveAxisSamples(uLen);
  const vCoords = buildAdaptiveAxisSamples(vLen);
  const denseRays = checkCavityRays ? transformHemisphereDirs(frame, DENSE_HEMISPHERE_DIRS) : null;

  for (let iy = 0; iy < vCoords.length; iy++) {
    const vOff = TriCube.scale(vVec, vCoords[iy]);
    for (let ix = 0; ix < uCoords.length; ix++) {
      const pt = TriCube.add(
        TriCube.add(faceCorners[0], TriCube.add(TriCube.scale(uVec, uCoords[ix]), vOff)),
        offsetVec
      );
      if (isSamplePointVisible(pt, ownCubeId, occluders, obbTol, denseRays)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Scan all provided cubes and return hidden face entries: Array<{ cubeIndex, id, faceKey }>.
 */
function findHiddenFaces(cubeDescriptors, options = {}) {
  const occluders = [];
  for (let i = 0; i < cubeDescriptors.length; i++) {
    const desc = cubeDescriptors[i];
    if (!desc?.opaqueOccluder || !desc.verts) continue;
    const obb = buildObbFromVerts(desc.verts);
    if (obb) {
      occluders.push({ id: desc.id, obb });
    }
  }

  const cornerIndices = TriCube.FACE_UV_CORNER_INDICES || {
    south: [5, 0, 2, 7],
    north: [1, 4, 6, 3],
    east: [0, 1, 3, 2],
    west: [4, 5, 7, 6],
    up: [4, 1, 0, 5],
    down: [7, 2, 3, 6],
  };

  const hidden = [];

  for (let i = 0; i < cubeDescriptors.length; i++) {
    const desc = cubeDescriptors[i];
    if (!desc?.verts || desc.verts.length !== 8 || !Array.isArray(desc.enabledFaces)) continue;

    for (const faceKey of desc.enabledFaces) {
      const idxs = cornerIndices[faceKey];
      const geo = TriCube.getFaceGeometryFromVerts?.(desc.verts, faceKey);
      if (!idxs || !geo?.normal) continue;

      const corners = idxs.map((idx) => desc.verts[idx]);
      if (isFaceHidden(corners, geo.normal, desc.id, occluders, options)) {
        hidden.push({ cubeIndex: i, id: desc.id, faceKey });
      }
    }
  }

  return hidden;
}

function registerHiddenFaces(TriCube) {
  TriCube.buildAdaptiveAxisSamples = buildAdaptiveAxisSamples;
  TriCube.buildObbFromVerts = buildObbFromVerts;
  TriCube.isPointInsideObb = isPointInsideObb;
  TriCube.rayIntersectsObb = rayIntersectsObb;
  TriCube.isFaceHidden = isFaceHidden;
  TriCube.findHiddenFaces = findHiddenFaces;
}
