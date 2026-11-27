/**
 * Pure math for aspect-ratio-locked UV resizing.
 * No Blockbench / THREE dependency (unit-testable).
 */
const UV_ASPECT_EPS = 1e-6;

function cleanUvValue(value, decimals = 4) {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Given an anchor size pair (anchorChanged, anchorOther) and a new value for the changed axis,
 * compute the proportional size for the other axis while preserving its sign (flipped UV stays flipped).
 */
function computeProportionalUvSize(anchorChanged, anchorOther, newChanged) {
  if (Math.abs(anchorChanged) <= UV_ASPECT_EPS || Math.abs(anchorOther) <= UV_ASPECT_EPS) {
    return null;
  }
  const ratio = Math.abs(anchorOther) / Math.abs(anchorChanged);
  const otherSign = anchorOther < 0 ? -1 : 1;
  return cleanUvValue(otherSign * Math.abs(newChanged) * ratio);
}

/**
 * Update the partner axis of a 4-element Blockbench UV [u1, v1, u2, v2] so its aspect ratio
 * matches anchorUv when `changedAxis` ('x' | 'y') was modified.
 * Returns a new [u1, v1, u2, v2] array, or null if no proportional adjustment applies.
 */
function applyProportionalUvResize(currentUv, anchorUv, changedAxis) {
  if (!currentUv || currentUv.length < 4 || !anchorUv || anchorUv.length < 4) return null;

  const anchorW = anchorUv[2] - anchorUv[0];
  const anchorH = anchorUv[3] - anchorUv[1];
  const newW = currentUv[2] - currentUv[0];
  const newH = currentUv[3] - currentUv[1];

  const next = currentUv.slice();
  if (changedAxis === 'x') {
    const targetH = computeProportionalUvSize(anchorW, anchorH, newW);
    if (targetH == null) return null;
    next[3] = cleanUvValue(next[1] + targetH);
    return next;
  }

  if (changedAxis === 'y') {
    const targetW = computeProportionalUvSize(anchorH, anchorW, newH);
    if (targetW == null) return null;
    next[2] = cleanUvValue(next[0] + targetW);
    return next;
  }

  return null;
}

function registerUvAspect(TriCube) {
  TriCube.cleanUvValue = cleanUvValue;
  TriCube.computeProportionalUvSize = computeProportionalUvSize;
  TriCube.applyProportionalUvResize = applyProportionalUvResize;
}
