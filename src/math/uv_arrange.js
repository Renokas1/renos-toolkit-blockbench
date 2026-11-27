/**
 * Pure math for spatially arranging selected cube face UVs to match their
 * 3D layout in the viewport (preserving relative positions, uniform texel density,
 * and choosing optimal 0/90/180/270 deg UV rotation per face).
 *
 * No Blockbench / THREE dependency (unit-testable).
 */
const UV_ROTATION_DIRS = [
  { rotation: 0, du: [1, 0], dv: [0, 1], swapped: false },
  { rotation: 90, du: [0, -1], dv: [1, 0], swapped: true },
  { rotation: 180, du: [-1, 0], dv: [0, -1], swapped: false },
  { rotation: 270, du: [0, 1], dv: [-1, 0], swapped: true },
];

/**
 * Derive an orthonormal 2D projection frame { normal, right, down } from the selected
 * faces' area-weighted average normal and optional camera orientation hints.
 */
function computeSpatialProjectionFrame(faces, options = {}) {
  const { cameraDir = null, cameraUp = null, cameraRight = null } = options;

  // Area-weighted average outward normal across all selected faces
  let sumN = [0, 0, 0];
  for (const f of faces) {
    if (!f?.corners || f.corners.length !== 4) continue;
    const uVec = TriCube.sub(f.corners[1], f.corners[0]);
    const vVec = TriCube.sub(f.corners[3], f.corners[0]);
    const area = TriCube.length(TriCube.cross(uVec, vVec));
    let n = f.normal ? TriCube.normalize(f.normal) : TriCube.normalize(TriCube.cross(vVec, uVec));
    if (!n) continue;
    // Align face normal toward camera (away from camera look direction) if cameraDir provided
    if (cameraDir && TriCube.dot(n, cameraDir) > 0) {
      n = TriCube.scale(n, -1);
    }
    sumN = TriCube.add(sumN, TriCube.scale(n, Math.max(area, 0.01)));
  }

  let normal = TriCube.normalize(sumN);
  if (!normal && cameraDir) {
    normal = TriCube.normalize(TriCube.scale(cameraDir, -1));
  }
  if (!normal) {
    normal = [0, 0, 1];
  }

  // Build up axis from cameraUp (or world Y / cameraRight fallback) orthogonalized to normal
  let upHint = cameraUp ? TriCube.normalize(cameraUp) : [0, 1, 0];
  let upOrtho = upHint
    ? TriCube.sub(upHint, TriCube.scale(normal, TriCube.dot(upHint, normal)))
    : null;
  let up = upOrtho ? TriCube.normalize(upOrtho) : null;

  if (!up && cameraRight) {
    up = TriCube.normalize(TriCube.cross(normal, cameraRight));
  }
  if (!up) {
    const fallback = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [0, 0, -1];
    up = TriCube.normalize(
      TriCube.sub(fallback, TriCube.scale(normal, TriCube.dot(fallback, normal)))
    );
  }

  // With normal pointing toward viewer (+Z_view) and up pointing up (+Y_view),
  // cross(up, normal) = +X_view (right on screen), and down = -up (+V in UV space).
  let right = TriCube.normalize(TriCube.cross(up, normal));
  if (cameraRight && right && TriCube.dot(right, cameraRight) < 0) {
    right = TriCube.scale(right, -1);
  }
  const down = TriCube.scale(up, -1);

  return { normal, right, up, down };
}

/**
 * Pick the Minecraft/Blockbench UV rotation (0, 90, 180, 270) whose texture axes
 * align best with the face's projected 2D axes (u2d, v2d) in (right, down) space.
 */
function pickBestUvRotation(u2d, v2d) {
  const uLen = Math.hypot(u2d[0], u2d[1]);
  const vLen = Math.hypot(v2d[0], v2d[1]);
  const uHat = uLen > 1e-6 ? [u2d[0] / uLen, u2d[1] / uLen] : [1, 0];
  const vHat = vLen > 1e-6 ? [v2d[0] / vLen, v2d[1] / vLen] : [0, 1];

  let best = UV_ROTATION_DIRS[0];
  let bestScore = -Infinity;

  for (const cand of UV_ROTATION_DIRS) {
    const score =
      cand.du[0] * uHat[0] +
      cand.du[1] * uHat[1] +
      cand.dv[0] * vHat[0] +
      cand.dv[1] * vHat[1];
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return { rotation: best.rotation, swapped: best.swapped, score: bestScore };
}

function cleanLayoutVal(v) {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Arrange a list of face descriptors into UV coordinates matching their 3D spatial layout.
 *
 * faceDescriptors: Array<{ corners: [TL, TR, BR, BL], normal?: [x,y,z], id?: any }>
 * options: { uvWidth = 16, uvHeight = 16, margin = 0.5, cameraDir, cameraUp, cameraRight }
 *
 * Returns { valid, frame, scale, placements: Array<{ index, uv: [u1,v1,u2,v2], rotation }> }
 */
function computeSpatialUvLayout(faceDescriptors, options = {}) {
  const {
    uvWidth = 16,
    uvHeight = 16,
    margin = 0.5,
    cameraDir = null,
    cameraUp = null,
    cameraRight = null,
  } = options;

  if (!Array.isArray(faceDescriptors) || !faceDescriptors.length) {
    return { valid: false, error: 'Select one or more cube faces first.' };
  }

  const frame = computeSpatialProjectionFrame(faceDescriptors, {
    cameraDir,
    cameraUp,
    cameraRight,
  });

  const boxes = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < faceDescriptors.length; i++) {
    const f = faceDescriptors[i];
    if (!f?.corners || f.corners.length !== 4) continue;

    const tl = f.corners[0];
    const tr = f.corners[1];
    const br = f.corners[2];
    const bl = f.corners[3];

    const uVec = TriCube.sub(tr, tl);
    const vVec = TriCube.sub(bl, tl);
    const w3d = Math.max(TriCube.length(uVec), 0.0625);
    const h3d = Math.max(TriCube.length(vVec), 0.0625);

    const center = TriCube.scale(
      TriCube.add(TriCube.add(tl, tr), TriCube.add(br, bl)),
      0.25
    );
    const cx = TriCube.dot(center, frame.right);
    const cy = TriCube.dot(center, frame.down);

    const u2d = [TriCube.dot(uVec, frame.right), TriCube.dot(uVec, frame.down)];
    const v2d = [TriCube.dot(vVec, frame.right), TriCube.dot(vVec, frame.down)];
    const rotInfo = pickBestUvRotation(u2d, v2d);

    const rectW = rotInfo.swapped ? h3d : w3d;
    const rectH = rotInfo.swapped ? w3d : h3d;

    const x1 = cx - rectW * 0.5;
    const y1 = cy - rectH * 0.5;
    const x2 = cx + rectW * 0.5;
    const y2 = cy + rectH * 0.5;

    if (x1 < minX) minX = x1;
    if (x2 > maxX) maxX = x2;
    if (y1 < minY) minY = y1;
    if (y2 > maxY) maxY = y2;

    boxes.push({
      index: i,
      x1,
      y1,
      x2,
      y2,
      rotation: rotInfo.rotation,
    });
  }

  if (!boxes.length) {
    return { valid: false, error: 'Could not read geometry for the selected faces.' };
  }

  const spanX = Math.max(maxX - minX, 1e-4);
  const spanY = Math.max(maxY - minY, 1e-4);

  const safeMarginX = Math.min(margin, uvWidth * 0.1);
  const safeMarginY = Math.min(margin, uvHeight * 0.1);
  const availW = Math.max(uvWidth - safeMarginX * 2, 1);
  const availH = Math.max(uvHeight - safeMarginY * 2, 1);

  const scale = Math.min(availW / spanX, availH / spanY);
  const usedW = spanX * scale;
  const usedH = spanY * scale;
  const offsetX = (uvWidth - usedW) * 0.5;
  const offsetY = (uvHeight - usedH) * 0.5;

  const placements = boxes.map((b) => ({
    index: b.index,
    rotation: b.rotation,
    uv: [
      cleanLayoutVal(offsetX + (b.x1 - minX) * scale),
      cleanLayoutVal(offsetY + (b.y1 - minY) * scale),
      cleanLayoutVal(offsetX + (b.x2 - minX) * scale),
      cleanLayoutVal(offsetY + (b.y2 - minY) * scale),
    ],
  }));

  return {
    valid: true,
    frame,
    scale,
    placements,
  };
}

function registerUvArrange(TriCube) {
  TriCube.computeSpatialProjectionFrame = computeSpatialProjectionFrame;
  TriCube.pickBestUvRotation = pickBestUvRotation;
  TriCube.computeSpatialUvLayout = computeSpatialUvLayout;
}
