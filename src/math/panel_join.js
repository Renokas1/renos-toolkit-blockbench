/**
 * Pure math for Panel Join Tool:
 *  - Miter mode: extend/trim Cube A & Cube B along their in-plane reach axes
 *    so Face A and Face B meet flush along their exact 3D intersection line.
 *  - Bevel mode: pull Cube A & Cube B back from the intersection line by bevelSize
 *    and generate 1..N chamfer/curved bevel cubes bridging them smoothly.
 *
 * No Blockbench / THREE dependency (unit-testable).
 */

/** Blockbench getGlobalVertexPositions() vertex indices for each face (quad loop order). */
const FACE_VERTEX_INDICES = {
  east: [0, 1, 3, 2],
  west: [4, 5, 7, 6],
  up: [0, 1, 4, 5],
  down: [2, 3, 6, 7],
  south: [0, 2, 7, 5],
  north: [1, 3, 6, 4],
};

/** Face axis (0=X, 1=Y, 2=Z) and outward sign (+1 = to, -1 = from). */
const FACE_AXIS_INFO = {
  east: { axis: 0, sign: 1 },
  west: { axis: 0, sign: -1 },
  up: { axis: 1, sign: 1 },
  down: { axis: 1, sign: -1 },
  south: { axis: 2, sign: 1 },
  north: { axis: 2, sign: -1 },
};

/**
 * Corner indices in getGlobalVertexPositions() matching from/to flags on each axis:
 * 0:(1,1,1) 1:(1,1,0) 2:(1,0,1) 3:(1,0,0) 4:(0,1,0) 5:(0,1,1) 6:(0,0,0) 7:(0,0,1)
 */
const VERTEX_AXIS_FLAGS = [
  [1, 1, 1],
  [1, 1, 0],
  [1, 0, 1],
  [1, 0, 0],
  [0, 1, 0],
  [0, 1, 1],
  [0, 0, 0],
  [0, 0, 1],
];

/**
 * Extract local unit axes (x, y, z) in display space from a cube's 8 global vertices.
 */
function extractCubeLocalAxes(verts) {
  if (!verts || verts.length !== 8) return null;
  const xRaw = TriCube.sub(verts[3], verts[6]);
  const yRaw = TriCube.sub(verts[4], verts[6]);
  const zRaw = TriCube.sub(verts[7], verts[6]);

  let x = TriCube.normalize(xRaw);
  let y = TriCube.normalize(yRaw);
  let z = TriCube.normalize(zRaw);

  // Recover a zero-thickness axis via cross product of the other two
  if (!x && y && z) x = TriCube.normalize(TriCube.cross(y, z));
  if (!y && z && x) y = TriCube.normalize(TriCube.cross(z, x));
  if (!z && x && y) z = TriCube.normalize(TriCube.cross(x, y));

  if (!x || !y || !z) return null;
  return [x, y, z];
}

/**
 * Return { center, normal, corners } for a named face from a cube's 8 global vertices.
 */
function getFaceGeometryFromVerts(verts, faceName) {
  const idxs = FACE_VERTEX_INDICES[faceName];
  const info = FACE_AXIS_INFO[faceName];
  const axes = extractCubeLocalAxes(verts);
  if (!idxs || !info || !axes) return null;

  const corners = idxs.map((i) => verts[i].slice());
  const center = TriCube.scale(
    corners.reduce((acc, p) => TriCube.add(acc, p), [0, 0, 0]),
    0.25
  );
  const normal = TriCube.scale(axes[info.axis], info.sign);
  return { center, normal, corners, axes, faceAxis: info.axis, faceSign: info.sign };
}

/**
 * Analytical 3D intersection line of Plane A (originA, normalA) and Plane B (originB, normalB).
 * Returns { point, dir } where point is the line point closest to refPoint.
 */
function intersectPlanes(originA, normalA, originB, normalB, refPoint) {
  const nA = TriCube.normalize(normalA);
  const nB = TriCube.normalize(normalB);
  if (!nA || !nB) return null;

  const crossAB = TriCube.cross(nA, nB);
  if (TriCube.length(crossAB) < 1e-4) return null;
  const dir = TriCube.normalize(crossAB);

  const dA = TriCube.dot(originA, nA);
  const dB = TriCube.dot(originB, nB);
  const c = TriCube.dot(nA, nB);
  const denom = 1 - c * c;
  if (Math.abs(denom) < 1e-6) return null;

  const a = (dA - c * dB) / denom;
  const b = (dB - c * dA) / denom;
  const p0 = TriCube.add(TriCube.scale(nA, a), TriCube.scale(nB, b));

  const ref = refPoint || TriCube.scale(TriCube.add(originA, originB), 0.5);
  const t = TriCube.dot(TriCube.sub(ref, p0), dir);
  const point = TriCube.add(p0, TriCube.scale(dir, t));

  return { point, dir };
}

/**
 * Return the 2 vertex indices on faceName that lie on `side` ('from'=0 or 'to'=1) along `axis`.
 */
function getFaceSideEdgeIndices(faceName, axis, sideFlag) {
  const idxs = FACE_VERTEX_INDICES[faceName];
  return idxs.filter((vi) => VERTEX_AXIS_FLAGS[vi][axis] === sideFlag);
}

/** Convert Blockbench getGlobalVertexPositions() order (0..7) to ghost wireframe order. */
function bbVertsToGhostOrder(verts) {
  return [
    verts[6],
    verts[3],
    verts[4],
    verts[1],
    verts[7],
    verts[2],
    verts[5],
    verts[0],
  ];
}

/**
 * Compute updated 8 display vertices when shifting cube.from[axis] or cube.to[axis] by delta.
 */
function shiftCubeVertsOnSide(verts, axisHat, axis, sideFlag, delta) {
  const offset = TriCube.scale(axisHat, delta);
  return verts.map((v, i) =>
    VERTEX_AXIS_FLAGS[i][axis] === sideFlag ? TriCube.add(v, offset) : v.slice()
  );
}

/**
 * Solve how to extend/trim one panel (cubeInfo) along its in-plane reach axis so its
 * active outer edge meets targetPlane (minus optional bevelSetback).
 */
function solvePanelAdjustment(cubeInfo, otherFace, line, bevelSetback, minSize) {
  const geo = getFaceGeometryFromVerts(cubeInfo.verts, cubeInfo.face);
  if (!geo) return { valid: false, error: 'Invalid cube geometry.' };

  const inPlaneAxes = [0, 1, 2].filter((ax) => ax !== geo.faceAxis);

  // Choose the in-plane axis that moves most directly toward the other face's plane
  let reachAxis = inPlaneAxes[0];
  let bestAbsDot = Math.abs(TriCube.dot(geo.axes[inPlaneAxes[0]], otherFace.normal));
  for (let i = 1; i < inPlaneAxes.length; i++) {
    const d = Math.abs(TriCube.dot(geo.axes[inPlaneAxes[i]], otherFace.normal));
    if (d > bestAbsDot) {
      bestAbsDot = d;
      reachAxis = inPlaneAxes[i];
    }
  }

  if (bestAbsDot < 1e-4) {
    return { valid: false, error: 'Panel orientation cannot reach the other face plane.' };
  }

  const reachHat = geo.axes[reachAxis];
  const fromEdgeIdx = getFaceSideEdgeIndices(cubeInfo.face, reachAxis, 0);
  const toEdgeIdx = getFaceSideEdgeIndices(cubeInfo.face, reachAxis, 1);

  const midFrom = TriCube.scale(
    TriCube.add(cubeInfo.verts[fromEdgeIdx[0]], cubeInfo.verts[fromEdgeIdx[1]]),
    0.5
  );
  const midTo = TriCube.scale(
    TriCube.add(cubeInfo.verts[toEdgeIdx[0]], cubeInfo.verts[toEdgeIdx[1]]),
    0.5
  );

  // Pick the side closer to the other face center (fallback: closer to click hitPoint)
  const dFrom = TriCube.distance(midFrom, otherFace.center);
  const dTo = TriCube.distance(midTo, otherFace.center);
  const sideFlag = dTo <= dFrom ? 1 : 0; // 1 = 'to', 0 = 'from'
  const activeMid = sideFlag === 1 ? midTo : midFrom;
  const activeEdgeIdx = sideFlag === 1 ? toEdgeIdx : fromEdgeIdx;

  // Signed distance along reachHat from activeMid to otherFace's plane (i.e. intersection line)
  const denom = TriCube.dot(reachHat, otherFace.normal);
  const tHit = TriCube.dot(TriCube.sub(otherFace.center, activeMid), otherFace.normal) / denom;

  // Pull back from intersection line by bevelSetback toward cube center
  const setbackSigned = sideFlag === 1 ? -bevelSetback : bevelSetback;
  const delta = tHit + setbackSigned;

  const newFrom = cubeInfo.from.slice();
  const newTo = cubeInfo.to.slice();
  if (sideFlag === 1) {
    newTo[reachAxis] += delta;
  } else {
    newFrom[reachAxis] += delta;
  }

  if (newTo[reachAxis] - newFrom[reachAxis] < minSize) {
    return {
      valid: false,
      error: 'Bevel size is too large for this panel — reduce bevel size (- key).',
    };
  }

  const newVerts = shiftCubeVertsOnSide(cubeInfo.verts, reachHat, reachAxis, sideFlag, delta);
  const ghostCorners = bbVertsToGhostOrder(newVerts);
  const edgeA = newVerts[activeEdgeIdx[0]];
  const edgeB = newVerts[activeEdgeIdx[1]];

  // Outward surface tangent across the active edge (pointing toward the intersection line)
  const tangent = TriCube.scale(reachHat, sideFlag === 1 ? 1 : -1);

  // Estimate cube thickness along its face axis (used as default bevel depth)
  const thickness = Math.abs(cubeInfo.to[geo.faceAxis] - cubeInfo.from[geo.faceAxis]);

  return {
    valid: true,
    reachAxis,
    side: sideFlag === 1 ? 'to' : 'from',
    delta,
    newFrom: TriCube.cleanPivotVec3 ? TriCube.cleanPivotVec3(newFrom) : newFrom,
    newTo: TriCube.cleanPivotVec3 ? TriCube.cleanPivotVec3(newTo) : newTo,
    newVerts,
    ghostCorners,
    edge: {
      a: edgeA,
      b: edgeB,
      tangent,
      normal: geo.normal,
    },
    thickness,
  };
}

/**
 * Compute Panel Join (Miter or Bevel) between two cube faces.
 *
 * panelA / panelB: { verts: ArrayVector3[8], from: [x,y,z], to: [x,y,z], face: FaceName }
 */
function computePanelJoin(panelA, panelB, options = {}) {
  const {
    mode = 'miter', // 'miter' | 'bevel'
    bevelSize = 2,
    bevelSegments = 1,
    curveMode = 'smooth',
    minSize = 0.0625,
    biasCenter = null,
  } = options;

  const geoA = getFaceGeometryFromVerts(panelA.verts, panelA.face);
  const geoB = getFaceGeometryFromVerts(panelB.verts, panelB.face);
  if (!geoA || !geoB) {
    return { valid: false, error: 'Could not read face geometry.' };
  }

  const line = intersectPlanes(geoA.center, geoA.normal, geoB.center, geoB.normal);
  if (!line) {
    return {
      valid: false,
      error: 'Faces are parallel — pick two angled faces (or use Edge Bridge).',
    };
  }

  const setback = mode === 'bevel' ? Math.max(0.125, bevelSize) : 0;

  const adjA = solvePanelAdjustment(panelA, geoB, line, setback, minSize);
  if (!adjA.valid) return adjA;

  const adjB = solvePanelAdjustment(panelB, geoA, line, setback, minSize);
  if (!adjB.valid) return adjB;

  let bevelCubes = [];
  if (mode === 'bevel') {
    const depth = Math.max(minSize, Math.min(adjA.thickness || 1, adjB.thickness || 1) || 1);
    const bridge = TriCube.computeEdgeBridge(adjA.edge, adjB.edge, {
      segments: bevelSegments,
      curveMode,
      depth,
      minEdgeLength: minSize,
      biasCenter,
    });
    if (!bridge.valid) {
      return { valid: false, error: bridge.error || 'Could not compute bevel geometry.' };
    }
    bevelCubes = bridge.cubes;
  }

  return {
    valid: true,
    mode,
    line,
    panelA: adjA,
    panelB: adjB,
    bevelCubes,
  };
}

function registerPanelJoin(TriCube) {
  TriCube.FACE_VERTEX_INDICES = FACE_VERTEX_INDICES;
  TriCube.FACE_AXIS_INFO = FACE_AXIS_INFO;
  TriCube.extractCubeLocalAxes = extractCubeLocalAxes;
  TriCube.getFaceGeometryFromVerts = getFaceGeometryFromVerts;
  TriCube.intersectPlanes = intersectPlanes;
  TriCube.computePanelJoin = computePanelJoin;
}
