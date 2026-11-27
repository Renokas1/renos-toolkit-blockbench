/**
 * Pure math for bridging two 3D cube edges with 1..N flat or smoothly curved cubes.
 * No Blockbench / THREE dependency (unit-testable).
 */
const BRIDGE_EPS = 1e-6;

function lerpVec3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function evalHermite(p0, p1, m0, m1, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return [
    h00 * p0[0] + h10 * m0[0] + h01 * p1[0] + h11 * m1[0],
    h00 * p0[1] + h10 * m0[1] + h01 * p1[1] + h11 * m1[1],
    h00 * p0[2] + h10 * m0[2] + h01 * p1[2] + h11 * m1[2],
  ];
}

/**
 * Exact circular-arc Hermite tangent scale for chord length L and turn angle theta:
 *   m = 2 * L * tan(theta / 4) / sin(theta / 2)
 * Gives an exact straight line at theta -> 0, exact 90 deg arc, and exact 180 deg wheel arch.
 */
function hermiteTangentScale(chordLen, tStart, tEnd) {
  const cosTheta = Math.max(-1, Math.min(1, TriCube.dot(tStart, tEnd)));
  const theta = Math.acos(cosTheta);
  if (theta < 1e-3) return chordLen;
  const halfSin = Math.sin(theta * 0.5);
  if (Math.abs(halfSin) < 1e-5) return chordLen;
  const scale = (2 * chordLen * Math.tan(theta * 0.25)) / halfSin;
  return Math.min(scale, chordLen * 2.2);
}

/**
 * Resolve endpoint pairing between edge A and edge B to avoid bowtie twist.
 */
function alignEdgePair(edgeA, edgeB, flipTwist = false) {
  const a0 = edgeA.a.slice();
  const a1 = edgeA.b.slice();
  const direct = TriCube.distance(a0, edgeB.a) + TriCube.distance(a1, edgeB.b);
  const swapped = TriCube.distance(a0, edgeB.b) + TriCube.distance(a1, edgeB.a);
  const useSwapped = flipTwist ? swapped >= direct : swapped < direct;
  const b0 = (useSwapped ? edgeB.b : edgeB.a).slice();
  const b1 = (useSwapped ? edgeB.a : edgeB.b).slice();
  return { a0, a1, b0, b1, swapped: useSwapped };
}

/**
 * Build an oriented box spec from a single bridge quad (p0, p1) -> (q0, q1).
 * Output matches computeCubeFromFourPoints / createCubeFromResult format.
 */
function buildBridgeSegmentCube(p0, p1, q0, q1, options = {}) {
  const {
    depth = 1,
    minEdgeLength = 0.0625,
    outwardNormalHint = null,
    biasCenter = null,
  } = options;

  const m0 = lerpVec3(p0, p1, 0.5);
  const m1 = lerpVec3(q0, q1, 0.5);
  const span = TriCube.sub(m1, m0);
  const uHat = TriCube.normalize(span);
  if (!uHat) return null;

  const railAvg = TriCube.scale(TriCube.add(TriCube.sub(p1, p0), TriCube.sub(q1, q0)), 0.5);
  const railOrtho = TriCube.sub(railAvg, TriCube.scale(uHat, TriCube.dot(railAvg, uHat)));
  const vHat = TriCube.normalize(railOrtho);
  if (!vHat) return null;

  const wHat = TriCube.normalize(TriCube.cross(uHat, vHat));
  if (!wHat) return null;

  const pts = [p0, p1, q0, q1];
  const center = TriCube.scale(
    pts.reduce((acc, p) => TriCube.add(acc, p), [0, 0, 0]),
    0.25
  );

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of pts) {
    const rel = TriCube.sub(p, center);
    const u = TriCube.dot(rel, uHat);
    const v = TriCube.dot(rel, vHat);
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const sizeU = maxU - minU;
  const sizeV = maxV - minV;
  const sizeW = Math.max(minEdgeLength, depth);
  if (sizeU < minEdgeLength || sizeV < minEdgeLength) return null;

  const anchor = TriCube.add(
    center,
    TriCube.add(TriCube.scale(uHat, minU), TriCube.scale(vHat, minV))
  );

  // Extrude INWARD: opposite outwardNormalHint when available, else toward biasCenter.
  let extrudeSign = 1;
  if (outwardNormalHint) {
    const d = TriCube.dot(wHat, outwardNormalHint);
    if (Math.abs(d) > 0.05) {
      extrudeSign = d > 0 ? -1 : 1;
    } else if (biasCenter) {
      extrudeSign = TriCube.resolveExtrudeSign(anchor, wHat, biasCenter);
    }
  } else if (biasCenter) {
    extrudeSign = TriCube.resolveExtrudeSign(anchor, wHat, biasCenter);
  }

  const sizes = [sizeU, sizeV, sizeW];
  const corners = TriCube.buildCubeCorners(
    anchor,
    uHat,
    vHat,
    wHat,
    sizeU,
    sizeV,
    sizeW,
    extrudeSign
  );

  return {
    valid: true,
    origin: anchor.slice(),
    from: [0, 0, 0],
    to: sizes.slice(),
    sizes,
    sideLength: Math.max(sizeU, sizeV, sizeW),
    extrudeSign,
    basis: { u: uHat, v: vHat, w: wHat },
    corners,
    worldAnchor: anchor,
  };
}

/**
 * Compute 1..N bridge/loft cube specs connecting edgeA to edgeB.
 *
 * edgeA / edgeB: { a: [x,y,z], b: [x,y,z], tangent?: [x,y,z], normal?: [x,y,z] }
 *   tangent points OUTWARD across the edge in the source face's plane (continuing the surface).
 *   normal points OUTWARD perpendicular to the source face.
 */
function computeEdgeBridge(edgeA, edgeB, options = {}) {
  const {
    segments = 1,
    curveMode = 'smooth',
    flipTwist = false,
    depth = 1,
    minEdgeLength = 0.0625,
    biasCenter = null,
  } = options;

  if (!edgeA?.a || !edgeA?.b || !edgeB?.a || !edgeB?.b) {
    return { valid: false, error: 'Pick two cube edges to bridge.' };
  }

  const count = Math.max(1, Math.min(12, Math.round(segments)));
  const { a0, a1, b0, b1 } = alignEdgePair(edgeA, edgeB, flipTwist);

  const chord0 = TriCube.sub(b0, a0);
  const chord1 = TriCube.sub(b1, a1);
  const len0 = TriCube.length(chord0);
  const len1 = TriCube.length(chord1);
  if (Math.max(len0, len1) < minEdgeLength) {
    return { valid: false, error: 'Selected edges are too close together.' };
  }

  const chordDir0 = TriCube.normalize(chord0);
  const chordDir1 = TriCube.normalize(chord1);
  const useSmooth =
    curveMode === 'smooth' && count > 1 && edgeA.tangent && edgeB.tangent;

  // Prepare tangents: tStart leaves edgeA, tEnd arrives at edgeB (= -edgeB.tangent).
  let tStart = useSmooth ? TriCube.normalize(edgeA.tangent) : null;
  let tEnd = useSmooth ? TriCube.normalize(TriCube.scale(edgeB.tangent, -1)) : null;

  // Guard against tangents pointing straight backwards from the chord.
  if (tStart && tEnd && chordDir0) {
    if (TriCube.dot(tStart, chordDir0) < -0.85 && TriCube.dot(tEnd, chordDir0) < -0.85) {
      tStart = null;
      tEnd = null;
    }
  }

  const scale0 = tStart && tEnd ? hermiteTangentScale(len0, tStart, tEnd) : len0;
  const scale1 = tStart && tEnd ? hermiteTangentScale(len1, tStart, tEnd) : len1;

  const rail0 = [];
  const rail1 = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    if (tStart && tEnd) {
      const m0A = TriCube.scale(tStart, scale0);
      const m0B = TriCube.scale(tEnd, scale0);
      const m1A = TriCube.scale(tStart, scale1);
      const m1B = TriCube.scale(tEnd, scale1);
      rail0.push(evalHermite(a0, b0, m0A, m0B, t));
      rail1.push(evalHermite(a1, b1, m1A, m1B, t));
    } else {
      rail0.push(lerpVec3(a0, b0, t));
      rail1.push(lerpVec3(a1, b1, t));
    }
  }

  const nA = edgeA.normal ? TriCube.normalize(edgeA.normal) : null;
  const nB = edgeB.normal ? TriCube.normalize(edgeB.normal) : null;

  const cubes = [];
  for (let i = 0; i < count; i++) {
    const midT = (i + 0.5) / count;
    let outHint = null;
    if (nA && nB) {
      outHint = TriCube.normalize(lerpVec3(nA, nB, midT));
    } else if (nA || nB) {
      outHint = nA || nB;
    }

    const cubeSpec = buildBridgeSegmentCube(rail0[i], rail1[i], rail0[i + 1], rail1[i + 1], {
      depth,
      minEdgeLength,
      outwardNormalHint: outHint,
      biasCenter,
    });
    if (!cubeSpec) {
      return { valid: false, error: 'Could not build valid bridge geometry for these edges.' };
    }
    cubes.push(cubeSpec);
  }

  return {
    valid: true,
    cubes,
    rail0,
    rail1,
    segmentCount: count,
    usedSmoothCurve: !!(tStart && tEnd),
  };
}

function registerEdgeBridge(TriCube) {
  TriCube.alignEdgePair = alignEdgePair;
  TriCube.computeEdgeBridge = computeEdgeBridge;
}
