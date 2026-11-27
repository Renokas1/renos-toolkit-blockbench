/**
 * Pure math helpers for transferring a cube pivot without moving its visual vertices.
 * No Blockbench / THREE dependency (unit-testable).
 */
function cleanPivotCoord(value, decimals = 4) {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function cleanPivotVec3(v, decimals = 4) {
  return [
    cleanPivotCoord(v[0], decimals),
    cleanPivotCoord(v[1], decimals),
    cleanPivotCoord(v[2], decimals),
  ];
}

function rotateVecAxis(v, axis, rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [x, y, z] = v;
  if (axis === 'X') return [x, y * c - z * s, y * s + z * c];
  if (axis === 'Y') return [x * c + z * s, y, -x * s + z * c];
  if (axis === 'Z') return [x * c - y * s, x * s + y * c, z];
  return [x, y, z];
}

/**
 * Apply intrinsic Euler rotation (matching THREE.Euler order, e.g. 'ZYX' or 'XYZ').
 * For order 'ABC', THREE computes R = R_A * R_B * R_C, so v' = R_A(R_B(R_C(v))).
 */
function applyEulerDeg(v, rotationDeg, order = 'ZYX') {
  const degToRad = Math.PI / 180;
  const angles = {
    X: (rotationDeg?.[0] || 0) * degToRad,
    Y: (rotationDeg?.[1] || 0) * degToRad,
    Z: (rotationDeg?.[2] || 0) * degToRad,
  };
  let out = v.slice();
  for (let i = order.length - 1; i >= 0; i--) {
    const ax = order[i];
    if (angles[ax]) out = rotateVecAxis(out, ax, angles[ax]);
  }
  return out;
}

/**
 * Inverse of applyEulerDeg: R^-1(v) = R_C^-1(R_B^-1(R_A^-1(v))).
 */
function applyInverseEulerDeg(v, rotationDeg, order = 'ZYX') {
  const degToRad = Math.PI / 180;
  const angles = {
    X: (rotationDeg?.[0] || 0) * degToRad,
    Y: (rotationDeg?.[1] || 0) * degToRad,
    Z: (rotationDeg?.[2] || 0) * degToRad,
  };
  let out = v.slice();
  for (let i = 0; i < order.length; i++) {
    const ax = order[i];
    if (angles[ax]) out = rotateVecAxis(out, ax, -angles[ax]);
  }
  return out;
}

/**
 * Compute new from/to bounds when moving a cube's origin from oldOrigin to newOrigin
 * while keeping every rotated vertex fixed in parent space:
 *   O_new + R * ((V + shift) - O_new) = O_old + R * (V - O_old)
 *   => shift = d - R^-1 * d, where d = O_new - O_old.
 */
function computeTransferredCubeBounds(from, to, oldOrigin, newOrigin, rotationDeg, eulerOrder = 'ZYX') {
  const d = TriCube.sub(newOrigin, oldOrigin);
  const invD = applyInverseEulerDeg(d, rotationDeg, eulerOrder);
  const shift = TriCube.sub(d, invD);

  return {
    origin: newOrigin.slice(),
    from: TriCube.add(from, shift),
    to: TriCube.add(to, shift),
    shift,
  };
}

function registerPivotTransfer(TriCube) {
  TriCube.cleanPivotCoord = cleanPivotCoord;
  TriCube.cleanPivotVec3 = cleanPivotVec3;
  TriCube.applyEulerDeg = applyEulerDeg;
  TriCube.applyInverseEulerDeg = applyInverseEulerDeg;
  TriCube.computeTransferredCubeBounds = computeTransferredCubeBounds;
}
