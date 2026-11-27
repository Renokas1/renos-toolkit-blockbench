/**
 * Coplanar triangle fill — bounding rect in pick plane, zero depth (single face).
 */
const DEFAULT_FILL_DEPTH = 0;

function computeTriangleFillFromThreePoints(p0, p1, p2, options = {}) {
  const {
    minEdgeLength = 0.0625,
    fillDepth = DEFAULT_FILL_DEPTH,
    roundOutput = true,
    gridStep = 0.0625,
  } = options;

  const u = TriCube.sub(p1, p0);
  const uLen = TriCube.length(u);
  if (uLen < minEdgeLength) {
    return { valid: false, error: 'Second pick is too close to the first — pick two distinct corners.' };
  }

  const uHat = TriCube.normalize(u);
  const vRaw = TriCube.sub(p2, p0);
  const v = TriCube.sub(vRaw, TriCube.scale(uHat, TriCube.dot(vRaw, uHat)));
  const vLen = TriCube.length(v);
  if (vLen < minEdgeLength) {
    return {
      valid: false,
      error: 'Third pick is collinear — pick a third corner of the triangle.',
    };
  }

  const vHat = TriCube.normalize(v);
  const wHat = TriCube.normalize(TriCube.cross(uHat, vHat));
  if (!wHat) {
    return { valid: false, error: 'Could not derive a plane from the three picks.' };
  }

  const triPoints = [p0, p1, p2];
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of triPoints) {
    const d = TriCube.sub(p, p0);
    const cu = TriCube.dot(d, uHat);
    const cv = TriCube.dot(d, vHat);
    minU = Math.min(minU, cu);
    maxU = Math.max(maxU, cu);
    minV = Math.min(minV, cv);
    maxV = Math.max(maxV, cv);
  }

  let sizeU = maxU - minU;
  let sizeV = maxV - minV;
  let anchor = TriCube.add(
    p0,
    TriCube.add(TriCube.scale(uHat, minU), TriCube.scale(vHat, minV))
  );

  if (roundOutput) {
    anchor = TriCube.roundVec3(anchor, gridStep);
    sizeU = TriCube.roundToGrid(sizeU, gridStep);
    sizeV = TriCube.roundToGrid(sizeV, gridStep);
  }

  if (sizeU < minEdgeLength || sizeV < minEdgeLength) {
    return { valid: false, error: 'Triangle fill is too small after grid rounding.' };
  }

  const extrudeSign = options.biasCenter
    ? TriCube.resolveExtrudeSign(anchor, wHat, options.biasCenter)
    : 1;

  const depth = fillDepth <= 0 ? 0 : roundOutput ? TriCube.roundToGrid(fillDepth, gridStep) : fillDepth;
  const sizes = [sizeU, sizeV, depth];
  const corners = TriCube.buildCubeCorners(
    anchor,
    uHat,
    vHat,
    wHat,
    sizeU,
    sizeV,
    depth,
    extrudeSign
  );

  return {
    valid: true,
    origin: anchor.slice(),
    from: [0, 0, 0],
    to: sizes.slice(),
    sizes,
    sideLength: Math.max(sizeU, sizeV, depth),
    extrudeSign,
    basis: { u: uHat, v: vHat, w: wHat },
    corners,
    worldAnchor: anchor,
    triangle: triPoints.map((p) => p.slice()),
    fillDepth: depth,
  };
}

/**
 * Project 3 world triangle points onto a face's UV space [0,1]x[0,1].
 * faceCornersUVOrder = [topLeft, topRight, bottomRight, bottomLeft] in display space.
 */
function projectTriangleToFaceUV(triangle, faceCornersUVOrder) {
  if (!triangle || triangle.length !== 3 || !faceCornersUVOrder || faceCornersUVOrder.length !== 4) {
    return null;
  }
  const tl = faceCornersUVOrder[0];
  const tr = faceCornersUVOrder[1];
  const bl = faceCornersUVOrder[3];

  const uVec = TriCube.sub(tr, tl);
  const vVec = TriCube.sub(bl, tl);
  const uLenSq = TriCube.dot(uVec, uVec);
  const vLenSq = TriCube.dot(vVec, vVec);
  if (uLenSq < 1e-8 || vLenSq < 1e-8) return null;

  return triangle.map((p) => {
    const rel = TriCube.sub(p, tl);
    const tx = Math.max(0, Math.min(1, TriCube.dot(rel, uVec) / uLenSq));
    const ty = Math.max(0, Math.min(1, TriCube.dot(rel, vVec) / vLenSq));
    return [tx, ty];
  });
}

/**
 * Compute pixel & Blockbench UV coordinates for a tile in a square atlas grid.
 * Uses padPx transparent border around each tile to prevent mipmap/filter bleed.
 */
function computeAtlasTileRect(tileIndex, gridSize = 4, atlasPx = 256, padPx = 1, uvWidth = 16, uvHeight = 16) {
  const tileSize = Math.floor(atlasPx / gridSize);
  const col = tileIndex % gridSize;
  const row = Math.floor(tileIndex / gridSize);
  const px = col * tileSize;
  const py = row * tileSize;
  const innerPx = px + padPx;
  const innerPy = py + padPx;
  const innerSize = tileSize - padPx * 2;

  const u1 = (innerPx / atlasPx) * uvWidth;
  const v1 = (innerPy / atlasPx) * uvHeight;
  const u2 = ((innerPx + innerSize) / atlasPx) * uvWidth;
  const v2 = ((innerPy + innerSize) / atlasPx) * uvHeight;

  return {
    col,
    row,
    px,
    py,
    tileSize,
    innerPx,
    innerPy,
    innerSize,
    uv: [u1, v1, u2, v2],
  };
}

/**
 * Inverse of computeAtlasTileRect: map a face's 4-element UV [u1, v1, u2, v2]
 * back to its atlas tile index (0 .. gridSize*gridSize - 1), or -1 if out of bounds.
 */
function getTileIndexFromFaceUv(uv, uvW = 16, uvH = 16, gridSize = 4) {
  if (!uv || uv.length < 4 || uvW <= 0 || uvH <= 0 || gridSize <= 0) return -1;
  const uMid = (uv[0] + uv[2]) * 0.5;
  const vMid = (uv[1] + uv[3]) * 0.5;
  if (!Number.isFinite(uMid) || !Number.isFinite(vMid)) return -1;
  if (uMid < 0 || uMid > uvW || vMid < 0 || vMid > uvH) return -1;

  const col = Math.max(0, Math.min(gridSize - 1, Math.floor((uMid / uvW) * gridSize)));
  const row = Math.max(0, Math.min(gridSize - 1, Math.floor((vMid / uvH) * gridSize)));
  return row * gridSize + col;
}

/**
 * Remap a face's 4-element UV [u1, v1, u2, v2] from srcTileUv to dstTileUv,
 * preserving exact relative position and flips inside the tile.
 */
function remapFaceUvBetweenTiles(faceUv, srcTileUv, dstTileUv) {
  if (!faceUv || faceUv.length < 4 || !srcTileUv || !dstTileUv) {
    return dstTileUv ? dstTileUv.slice() : [0, 0, 16, 16];
  }
  const sW = srcTileUv[2] - srcTileUv[0];
  const sH = srcTileUv[3] - srcTileUv[1];
  if (Math.abs(sW) < 1e-6 || Math.abs(sH) < 1e-6) return dstTileUv.slice();

  const dW = dstTileUv[2] - dstTileUv[0];
  const dH = dstTileUv[3] - dstTileUv[1];
  const mapU = (u) => dstTileUv[0] + ((u - srcTileUv[0]) / sW) * dW;
  const mapV = (v) => dstTileUv[1] + ((v - srcTileUv[1]) / sH) * dH;
  return [mapU(faceUv[0]), mapV(faceUv[1]), mapU(faceUv[2]), mapV(faceUv[3])];
}

/**
 * Rasterize a 2D UV triangle ([tx,ty] in [0,1]^2) into a binary coverage mask (0 or 1).
 * Uses conservative edge expansion (edgeExpandPx = 0.5) so seams have zero hairline gaps.
 */
function rasterizeTriangleMask(uvTri, width, height, edgeExpandPx = 0.5) {
  const mask = new Uint8Array(width * height);
  if (!uvTri || uvTri.length !== 3 || width <= 0 || height <= 0) return mask;

  let ax = uvTri[0][0] * width;
  let ay = uvTri[0][1] * height;
  let bx = uvTri[1][0] * width;
  let by = uvTri[1][1] * height;
  let cx = uvTri[2][0] * width;
  let cy = uvTri[2][1] * height;

  // Ensure positive signed area (CCW in pixel space)
  const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area2) < 1e-6) return mask;
  if (area2 < 0) {
    const tx = bx;
    const ty = by;
    bx = cx;
    by = cy;
    cx = tx;
    cy = ty;
  }

  const edges = [
    { x0: ax, y0: ay, dx: bx - ax, dy: by - ay, len: Math.hypot(bx - ax, by - ay) },
    { x0: bx, y0: by, dx: cx - bx, dy: cy - by, len: Math.hypot(cx - bx, cy - by) },
    { x0: cx, y0: cy, dx: ax - cx, dy: ay - cy, len: Math.hypot(ax - cx, ay - cy) },
  ];
  if (edges.some((e) => e.len < 1e-6)) return mask;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5;
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      let inside = true;
      for (let i = 0; i < 3; i++) {
        const e = edges[i];
        // For CCW triangle (dx*(py-y0) - dy*(px-x0)) >= 0 is inside
        const dist = (e.dx * (py - e.y0) - e.dy * (px - e.x0)) / e.len;
        if (dist < -edgeExpandPx) {
          inside = false;
          break;
        }
      }
      if (inside) mask[rowOff + x] = 1;
    }
  }

  return mask;
}

/**
 * Convert a Blockbench face UV [u1, v1, u2, v2] into a strict integer pixel bounding box
 * inside [0..srcW) x [0..srcH). Never falls back to the whole texture, even for sub-pixel UVs.
 */
function computeSourceUvPixelRect(uv, uvW, uvH, srcW, srcH) {
  if (!uv || uv.length < 4 || uvW <= 0 || uvH <= 0 || srcW <= 0 || srcH <= 0) return null;

  const flipX = uv[2] < uv[0];
  const flipY = uv[3] < uv[1];
  const uMin = Math.min(uv[0], uv[2]);
  const uMax = Math.max(uv[0], uv[2]);
  const vMin = Math.min(uv[1], uv[3]);
  const vMax = Math.max(uv[1], uv[3]);

  const rawX1 = (uMin / uvW) * srcW;
  const rawX2 = (uMax / uvW) * srcW;
  const rawY1 = (vMin / uvH) * srcH;
  const rawY2 = (vMax / uvH) * srcH;

  const eps = 1e-4;
  let x1;
  let x2;
  if (rawX2 - rawX1 <= eps) {
    x1 = Math.max(0, Math.min(srcW - 1, Math.floor(rawX1)));
    x2 = x1 + 1;
  } else {
    x1 = Math.max(0, Math.min(srcW - 1, Math.floor(rawX1 + eps)));
    x2 = Math.max(x1 + 1, Math.min(srcW, Math.ceil(rawX2 - eps)));
  }

  let y1;
  let y2;
  if (rawY2 - rawY1 <= eps) {
    y1 = Math.max(0, Math.min(srcH - 1, Math.floor(rawY1)));
    y2 = y1 + 1;
  } else {
    y1 = Math.max(0, Math.min(srcH - 1, Math.floor(rawY1 + eps)));
    y2 = Math.max(y1 + 1, Math.min(srcH, Math.ceil(rawY2 - eps)));
  }

  return {
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
    flipX,
    flipY,
  };
}

/**
 * Nearest-neighbor resample a cropped RGBA buffer (cropW x cropH) into (outW x outH),
 * respecting UV flip and Blockbench face rotation (0, 90, 180, 270 deg).
 * Strictly reads only inside [0..cropW-1] x [0..cropH-1] so outside pixels never bleed in.
 */
function resampleUvPixels(cropRgba, cropW, cropH, outW, outH, options = {}) {
  const { flipX = false, flipY = false, rotation = 0 } = options;
  const out = new Uint8ClampedArray(outW * outH * 4);
  if (!cropRgba || cropW <= 0 || cropH <= 0 || outW <= 0 || outH <= 0) return out;

  const rot = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;

  for (let y = 0; y < outH; y++) {
    const nv0 = (y + 0.5) / outH;
    for (let x = 0; x < outW; x++) {
      const nu0 = (x + 0.5) / outW;

      // Apply face UV rotation
      let nu = nu0;
      let nv = nv0;
      if (rot === 90) {
        nu = nv0;
        nv = 1 - nu0;
      } else if (rot === 180) {
        nu = 1 - nu0;
        nv = 1 - nv0;
      } else if (rot === 270) {
        nu = 1 - nv0;
        nv = nu0;
      }

      if (flipX) nu = 1 - nu;
      if (flipY) nv = 1 - nv;

      const sx = Math.max(0, Math.min(cropW - 1, Math.floor(nu * cropW)));
      const sy = Math.max(0, Math.min(cropH - 1, Math.floor(nv * cropH)));
      const srcOff = (sy * cropW + sx) * 4;
      const dstOff = (y * outW + x) * 4;
      out[dstOff] = cropRgba[srcOff];
      out[dstOff + 1] = cropRgba[srcOff + 1];
      out[dstOff + 2] = cropRgba[srcOff + 2];
      out[dstOff + 3] = cropRgba[srcOff + 3];
    }
  }

  return out;
}

function registerTriangleFromPoints(TriCube) {
  TriCube.DEFAULT_FILL_DEPTH = DEFAULT_FILL_DEPTH;
  TriCube.computeTriangleFillFromThreePoints = computeTriangleFillFromThreePoints;
  TriCube.projectTriangleToFaceUV = projectTriangleToFaceUV;
  TriCube.computeAtlasTileRect = computeAtlasTileRect;
  TriCube.getTileIndexFromFaceUv = getTileIndexFromFaceUv;
  TriCube.remapFaceUvBetweenTiles = remapFaceUvBetweenTiles;
  TriCube.rasterizeTriangleMask = rasterizeTriangleMask;
  TriCube.computeSourceUvPixelRect = computeSourceUvPixelRect;
  TriCube.resampleUvPixels = resampleUvPixels;
}
