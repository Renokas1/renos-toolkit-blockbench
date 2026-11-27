/**
 * Tri-Fill: single camera-facing face with an exact alpha-cutout triangle texture
 * packed into a shared atlas PNG (tri_fill_atlas.png), sampled from pick 1's texture.
 *
 * Java block codec (BB 5.x) only omits a face when face.texture === null.
 * texture:false still exports as "#missing".
 */
const LOCAL_FACE_NORMALS = {
  east: [1, 0, 0],
  west: [-1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
  south: [0, 0, 1],
  north: [0, 0, -1],
};

/**
 * Blockbench getGlobalVertexPositions() indices for each face in UV order:
 * [topLeft (u1,v1), topRight (u2,v1), bottomRight (u2,v2), bottomLeft (u1,v2)].
 */
const FACE_UV_CORNER_INDICES = {
  south: [5, 0, 2, 7],
  north: [1, 4, 6, 3],
  east: [0, 1, 3, 2],
  west: [4, 5, 7, 6],
  up: [4, 1, 0, 5],
  down: [7, 2, 3, 6],
};

const PLANE_NORMAL_PARALLEL_EPS = 0.9;
const TRI_ATLAS_BASE_NAME = 'tri_fill_atlas';
const TRI_ATLAS_GRID = 4; // 4x4 = 16 triangles per atlas
const TRI_ATLAS_PX = 256; // 64x64 px per tile
const TRI_ATLAS_PAD = 1; // 1px transparent padding on each side (62x62 active)
const FALLBACK_TRI_RGBA = [184, 192, 204, 255];

let isBakingTriFill = false;
const clearedTileBackup = new Map(); // key: `${texUuid}:${tileIdx}` -> ImageData

function isTriFillAtlasTexture(tex) {
  if (!tex) return false;
  const clean = (tex.name || '').replace(/\.png$/i, '');
  return clean === TRI_ATLAS_BASE_NAME || clean.startsWith(`${TRI_ATLAS_BASE_NAME}_`);
}

function getAtlasOrderNumber(tex) {
  const clean = (tex?.name || '').replace(/\.png$/i, '');
  if (clean === TRI_ATLAS_BASE_NAME) return 1;
  const match = clean.match(new RegExp(`^${TRI_ATLAS_BASE_NAME}_(\\d+)$`));
  return match ? parseInt(match[1], 10) : 9999;
}

function getAllTriFillAtlases() {
  if (typeof Texture === 'undefined' || !Array.isArray(Texture.all)) return [];
  return Texture.all
    .filter(isTriFillAtlasTexture)
    .sort((a, b) => getAtlasOrderNumber(a) - getAtlasOrderNumber(b));
}

function getCubeSceneObject(cube) {
  return cube?.scene_object || cube?.mesh || null;
}

function getCubeCenterDisplay(cube) {
  const verts = cube.getGlobalVertexPositions?.();
  if (!verts?.length) return [0, 0, 0];
  const sum = verts.reduce((acc, v) => TriCube.add(acc, v), [0, 0, 0]);
  return TriCube.scale(sum, 1 / verts.length);
}

function getCameraDisplayPosition() {
  if (typeof THREE === 'undefined' || !Preview?.selected?.camera) return null;
  const v = new THREE.Vector3();
  Preview.selected.camera.getWorldPosition(v);
  return TriCube.toSceneSpace(v);
}

function getWorldFaceNormal(cube, faceKey) {
  const local = LOCAL_FACE_NORMALS[faceKey];
  const obj = getCubeSceneObject(cube);
  if (!local || !obj || typeof THREE === 'undefined') return null;

  obj.updateWorldMatrix?.(true, false);
  const n = new THREE.Vector3(local[0], local[1], local[2]);
  const q = new THREE.Quaternion();
  obj.getWorldQuaternion(q);
  n.applyQuaternion(q);
  if (n.lengthSq() < 1e-12) return null;
  n.normalize();
  return [n.x, n.y, n.z];
}

function findFaceTowardCamera(cube, planeNormal) {
  if (!cube?.faces || !planeNormal) return null;

  const cam = getCameraDisplayPosition();
  const center = getCubeCenterDisplay(cube);
  const toCam = cam ? TriCube.normalize(TriCube.sub(cam, center)) : null;
  if (!toCam) return 'south';

  let bestKey = null;
  let bestDot = -Infinity;

  for (const key of TriCube.FACE_KEYS) {
    const n = getWorldFaceNormal(cube, key);
    if (!n) continue;
    if (Math.abs(TriCube.dot(n, planeNormal)) < PLANE_NORMAL_PARALLEL_EPS) continue;

    const toward = TriCube.dot(n, toCam);
    if (toward > bestDot) {
      bestDot = toward;
      bestKey = key;
    }
  }

  return bestKey || 'south';
}

function markFaceRemoved(face) {
  if (!face) return;
  face.enabled = false;
  face.texture = null;
  face.cullface = '';
}

function markHiddenFaces(cube, visibleKey) {
  for (const key of TriCube.FACE_KEYS) {
    if (key !== visibleKey) markFaceRemoved(cube.faces[key]);
  }
}

function faceHasExportTexture(face) {
  const t = face?.texture;
  return t != null && t !== false;
}

function countExportableFaces(cube) {
  if (!cube?.faces) return 0;
  return TriCube.FACE_KEYS.filter((key) => faceHasExportTexture(cube.faces[key])).length;
}

function resolveSourceFaceKey(sourceCube, pickFace) {
  if (!sourceCube?.faces) return null;

  if (pickFace && faceHasExportTexture(sourceCube.faces[pickFace])) {
    return pickFace;
  }

  // Prefer a textured face visible to the camera (never a hidden back/bottom face)
  const cam = getCameraDisplayPosition();
  const center = getCubeCenterDisplay(sourceCube);
  const toCam = cam ? TriCube.normalize(TriCube.sub(cam, center)) : null;

  if (toCam) {
    let bestVisible = null;
    let bestDot = -Infinity;
    for (const key of TriCube.FACE_KEYS) {
      if (!faceHasExportTexture(sourceCube.faces[key])) continue;
      const n = getWorldFaceNormal(sourceCube, key);
      if (!n) continue;
      const d = TriCube.dot(n, toCam);
      if (d > bestDot) {
        bestDot = d;
        bestVisible = key;
      }
    }
    if (bestVisible) return bestVisible;
  }

  return TriCube.FACE_KEYS.find((key) => faceHasExportTexture(sourceCube.faces[key])) || null;
}

function resolveTextureObject(face) {
  if (!face) return null;
  if (typeof face.getTexture === 'function') {
    const tex = face.getTexture();
    if (tex) return tex;
  }
  const t = face.texture;
  if (t && typeof t === 'object' && t.uuid) return t;
  if (typeof t === 'string' && typeof Texture !== 'undefined' && Array.isArray(Texture.all)) {
    return Texture.all.find((x) => x.uuid === t) || null;
  }
  return null;
}

function getTextureDrawable(tex) {
  if (!tex) return null;
  if (tex.canvas && tex.canvas.width > 0 && tex.canvas.height > 0) return tex.canvas;
  if (tex._triFillCanvas && tex._triFillCanvas.width > 0 && tex._triFillCanvas.height > 0) {
    return tex._triFillCanvas;
  }
  if (tex.img && (tex.img.naturalWidth > 0 || tex.img.width > 0)) return tex.img;
  return null;
}

function getTextureUvDimensions(tex) {
  const uvW =
    (typeof tex?.getUVWidth === 'function' ? tex.getUVWidth() : null) ||
    (typeof Project !== 'undefined' && Project?.texture_width) ||
    16;
  const uvH =
    (typeof tex?.getUVHeight === 'function' ? tex.getUVHeight() : null) ||
    (typeof Project !== 'undefined' && Project?.texture_height) ||
    16;
  return { uvW, uvH };
}

function readTextureRegionRgba(drawable, rect) {
  if (!drawable || !rect || typeof document === 'undefined') return null;

  // Read directly if drawable is already a 2D canvas, otherwise copy onto an exact-size canvas
  if (typeof drawable.getContext === 'function') {
    try {
      const ctx = drawable.getContext('2d');
      return ctx.getImageData(rect.x, rect.y, rect.width, rect.height).data;
    } catch (_) {}
  }

  const srcW = drawable.naturalWidth || drawable.width;
  const srcH = drawable.naturalHeight || drawable.height;
  if (!srcW || !srcH) return null;

  const tmp = document.createElement('canvas');
  tmp.width = srcW;
  tmp.height = srcH;
  const ctx = tmp.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(drawable, 0, 0, srcW, srcH);
  return ctx.getImageData(rect.x, rect.y, rect.width, rect.height).data;
}

function hasAnyOpaquePixel(rgbaData) {
  if (!rgbaData) return false;
  for (let i = 3; i < rgbaData.length; i += 4) {
    if (rgbaData[i] > 20) return true;
  }
  return false;
}

/**
 * Sample strictly the pixels inside the clicked cube face's UV rectangle (never the full texture).
 * Checks picks[0], then picks[1], then picks[2] so any textured clicked cube provides valid UV pixels.
 */
function sampleSourcePicksPixels(picks, width, height) {
  if (typeof document === 'undefined' || !Array.isArray(picks)) return null;

  for (const pick of picks) {
    const sourceCube = pick?.cube instanceof Cube ? pick.cube : null;
    if (!sourceCube?.faces) continue;

    const srcKey = resolveSourceFaceKey(sourceCube, pick.face);
    if (!srcKey) continue;

    const srcFace = sourceCube.faces[srcKey];
    const srcTex = resolveTextureObject(srcFace);
    const drawable = getTextureDrawable(srcTex);
    if (!drawable || !srcFace?.uv || srcFace.uv.length < 4) continue;

    const srcW = drawable.naturalWidth || drawable.width;
    const srcH = drawable.naturalHeight || drawable.height;
    if (!srcW || !srcH) continue;

    const { uvW, uvH } = getTextureUvDimensions(srcTex);
    const rect = TriCube.computeSourceUvPixelRect(srcFace.uv, uvW, uvH, srcW, srcH);
    if (!rect) continue;

    try {
      const cropRgba = readTextureRegionRgba(drawable, rect);
      if (!hasAnyOpaquePixel(cropRgba)) continue;

      return TriCube.resampleUvPixels(cropRgba, rect.width, rect.height, width, height, {
        flipX: rect.flipX,
        flipY: rect.flipY,
        rotation: srcFace.rotation || 0,
      });
    } catch (err) {
      console.warn('[Tri-Fill] Could not sample source face UV pixels:', err);
    }
  }

  return null;
}

function averageOpaqueColor(rgbaData) {
  if (!rgbaData) return FALLBACK_TRI_RGBA;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i < rgbaData.length; i += 4) {
    if (rgbaData[i + 3] > 20) {
      r += rgbaData[i];
      g += rgbaData[i + 1];
      b += rgbaData[i + 2];
      count++;
    }
  }
  if (!count) return FALLBACK_TRI_RGBA;
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count), 255];
}

function isAtlasTileEmpty(ctx, tileRect) {
  const data = ctx.getImageData(tileRect.px, tileRect.py, tileRect.tileSize, tileRect.tileSize).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 0) return false;
  }
  return true;
}

function findFirstEmptyTileIndex(tex) {
  const drawable = getTextureDrawable(tex);
  if (!drawable || typeof document === 'undefined') return -1;

  let ctx = null;
  if (tex.canvas && tex.canvas.width === TRI_ATLAS_PX && tex.canvas.height === TRI_ATLAS_PX) {
    ctx = tex.canvas.getContext('2d');
  } else {
    const tmp = document.createElement('canvas');
    tmp.width = TRI_ATLAS_PX;
    tmp.height = TRI_ATLAS_PX;
    ctx = tmp.getContext('2d');
    ctx.drawImage(drawable, 0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
  }

  const totalTiles = TRI_ATLAS_GRID * TRI_ATLAS_GRID;
  for (let idx = 0; idx < totalTiles; idx++) {
    const rect = TriCube.computeAtlasTileRect(idx, TRI_ATLAS_GRID, TRI_ATLAS_PX, TRI_ATLAS_PAD);
    if (isAtlasTileEmpty(ctx, rect)) return idx;
  }
  return -1;
}

/**
 * Find an existing tri_fill_atlas texture with a free tile, or prepare a new atlas.
 */
function findOrReserveAtlasSlot() {
  const existing = getAllTriFillAtlases();

  for (const tex of existing) {
    const tileIdx = findFirstEmptyTileIndex(tex);
    if (tileIdx !== -1) {
      return { tex, tileIndex: tileIdx, isNew: false };
    }
  }

  const usedNumbers = new Set(existing.map(getAtlasOrderNumber));
  let nextNum = 1;
  while (usedNumbers.has(nextNum)) nextNum++;
  const name = nextNum === 1 ? `${TRI_ATLAS_BASE_NAME}.png` : `${TRI_ATLAS_BASE_NAME}_${nextNum}.png`;
  return { tex: null, name, tileIndex: 0, isNew: true };
}

/**
 * Group all cube face references by `${atlas.uuid}:${tileIdx}`.
 * Returns Map<key, { atlas, tileIndex, refs: Array<{ cube, faceKey, face }> }>.
 */
function collectAtlasTileReferences(atlases) {
  const groups = new Map();
  if (typeof Cube === 'undefined' || !Array.isArray(Cube.all) || !atlases.length) return groups;

  const atlasByUuid = new Map();
  for (const tex of atlases) {
    if (tex?.uuid) atlasByUuid.set(tex.uuid, tex);
  }

  for (const cube of Cube.all) {
    if (!cube?.faces) continue;
    for (const key of TriCube.FACE_KEYS) {
      const face = cube.faces[key];
      if (!face || !faceHasExportTexture(face)) continue;
      const tex = resolveTextureObject(face);
      const atlas = tex?.uuid ? atlasByUuid.get(tex.uuid) : null;
      if (!atlas || !face.uv || face.uv.length < 4) continue;
      const { uvW, uvH } = getTextureUvDimensions(atlas);
      const tileIdx = TriCube.getTileIndexFromFaceUv(face.uv, uvW, uvH, TRI_ATLAS_GRID);
      if (tileIdx === -1) continue;

      const mapKey = `${atlas.uuid}:${tileIdx}`;
      let entry = groups.get(mapKey);
      if (!entry) {
        entry = { atlas, tileIndex: tileIdx, refs: [] };
        groups.set(mapKey, entry);
      }
      entry.refs.push({ cube, faceKey: key, face });
    }
  }
  return groups;
}

function collectUsedAtlasTileKeys(atlases) {
  return new Set(collectAtlasTileReferences(atlases).keys());
}

function getAtlasContext(tex) {
  const drawable = getTextureDrawable(tex);
  if (!drawable || typeof document === 'undefined') return null;
  if (tex.canvas && tex.canvas.width === TRI_ATLAS_PX && tex.canvas.height === TRI_ATLAS_PX) {
    return tex.canvas.getContext('2d');
  }
  const tmp = document.createElement('canvas');
  tmp.width = TRI_ATLAS_PX;
  tmp.height = TRI_ATLAS_PX;
  const ctx = tmp.getContext('2d');
  ctx.drawImage(drawable, 0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
  return ctx;
}

function applyAtlasTileMutations(tex, tilesToClear, tilesToRestore) {
  if (!tilesToClear.length && !tilesToRestore.length) return;

  const runOnCtx = (ctx) => {
    for (const rect of tilesToClear) {
      ctx.clearRect(rect.px, rect.py, rect.tileSize, rect.tileSize);
    }
    for (const item of tilesToRestore) {
      ctx.putImageData(item.imageData, item.rect.px, item.rect.py);
    }
  };

  if (typeof tex.edit === 'function') {
    tex.edit(
      (canvas) => {
        const ctx = canvas.getContext('2d');
        runOnCtx(ctx);
        tex._triFillCanvas = canvas;
      },
      { no_undo: true }
    );
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = TRI_ATLAS_PX;
    canvas.height = TRI_ATLAS_PX;
    const ctx = canvas.getContext('2d');
    const drawable = getTextureDrawable(tex);
    if (drawable) ctx.drawImage(drawable, 0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
    runOnCtx(ctx);
    tex._triFillCanvas = canvas;
    if (tex.canvas && typeof tex.canvas.getContext === 'function') {
      const tctx = tex.canvas.getContext('2d');
      tctx.clearRect(0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
      tctx.drawImage(canvas, 0, 0);
    }
    tex.updateSource?.(canvas.toDataURL('image/png'));
    tex.updateMaterial?.();
  }
}

/**
 * Reconcile all tri_fill_atlas textures against Cube.all:
 *  - Any non-empty tile no longer referenced by any cube is backed up and cleared to transparent.
 *  - On Undo/Redo, any referenced empty tile with a backup is restored cleanly.
 */
function reconcileTriFillAtlases(options = {}) {
  if (isBakingTriFill) return { cleared: 0, restored: 0 };
  const atlases = getAllTriFillAtlases();
  if (!atlases.length) return { cleared: 0, restored: 0 };

  const allowRestore = !!options.allowRestore;
  const allowClear = options.allowClear !== false;
  const used = collectUsedAtlasTileKeys(atlases);
  const totalTiles = TRI_ATLAS_GRID * TRI_ATLAS_GRID;

  let clearedCount = 0;
  let restoredCount = 0;

  for (const tex of atlases) {
    const ctx = getAtlasContext(tex);
    if (!ctx) continue;

    const tilesToClear = [];
    const tilesToRestore = [];

    for (let idx = 0; idx < totalTiles; idx++) {
      const rect = TriCube.computeAtlasTileRect(idx, TRI_ATLAS_GRID, TRI_ATLAS_PX, TRI_ATLAS_PAD);
      const key = `${tex.uuid}:${idx}`;
      const isUsed = used.has(key);
      const isEmpty = isAtlasTileEmpty(ctx, rect);

      if (allowClear && !isUsed && !isEmpty) {
        const snapshot = ctx.getImageData(rect.px, rect.py, rect.tileSize, rect.tileSize);
        clearedTileBackup.set(key, snapshot);
        tilesToClear.push(rect);
        clearedCount++;
      } else if (allowRestore && isUsed && isEmpty && clearedTileBackup.has(key)) {
        tilesToRestore.push({ rect, imageData: clearedTileBackup.get(key) });
        clearedTileBackup.delete(key);
        restoredCount++;
      }
    }

    if (tilesToClear.length || tilesToRestore.length) {
      applyAtlasTileMutations(tex, tilesToClear, tilesToRestore);
    }
  }

  return { cleared: clearedCount, restored: restoredCount };
}

/**
 * Compact used tiles from later tri_fill_atlas textures into open slots on earlier atlases,
 * remap affected cubes' face texture & UV, and remove any trailing atlases that become empty.
 */
function compactTriFillAtlases(options = {}) {
  if (isBakingTriFill) return { moved: 0, removedAtlases: 0 };

  const atlases = getAllTriFillAtlases();
  if (atlases.length < 2) {
    return { moved: 0, removedAtlases: 0 };
  }

  const useUndo = options.useUndo !== false && typeof Undo !== 'undefined';
  const totalTiles = TRI_ATLAS_GRID * TRI_ATLAS_GRID;

  isBakingTriFill = true;
  try {
    // First clear any unreferenced tiles so all open slots are discovered
    const initialRefs = collectAtlasTileReferences(atlases);

    // Build free slot queue on each atlas (based on actual cube references)
    const freeSlotsByAtlas = atlases.map((atlas) => {
      const free = [];
      for (let idx = 0; idx < totalTiles; idx++) {
        if (!initialRefs.has(`${atlas.uuid}:${idx}`)) free.push(idx);
      }
      return free;
    });

    // Plan moves from later atlases (highest index first) into earliest atlas with free slots
    const moves = [];
    const remainingUsedCount = atlases.map((atlas) => {
      let count = 0;
      for (let idx = 0; idx < totalTiles; idx++) {
        if (initialRefs.has(`${atlas.uuid}:${idx}`)) count++;
      }
      return count;
    });

    for (let srcIdx = atlases.length - 1; srcIdx >= 1; srcIdx--) {
      const srcAtlas = atlases[srcIdx];
      for (let tileIdx = 0; tileIdx < totalTiles; tileIdx++) {
        const entry = initialRefs.get(`${srcAtlas.uuid}:${tileIdx}`);
        if (!entry) continue;

        // Find earliest atlas < srcIdx that has a free slot
        let dstIdx = -1;
        for (let k = 0; k < srcIdx; k++) {
          if (freeSlotsByAtlas[k].length > 0) {
            dstIdx = k;
            break;
          }
        }
        if (dstIdx === -1) break;

        const dstTileIdx = freeSlotsByAtlas[dstIdx].shift();
        moves.push({
          srcAtlas,
          srcTileIdx: tileIdx,
          dstAtlas: atlases[dstIdx],
          dstTileIdx,
          refs: entry.refs,
        });
        remainingUsedCount[srcIdx]--;
        remainingUsedCount[dstIdx]++;
        freeSlotsByAtlas[srcIdx].push(tileIdx);
      }
    }

    const emptyAtlasesToRemove = [];
    for (let i = atlases.length - 1; i >= 0; i--) {
      if (remainingUsedCount[i] === 0 && (atlases.length > 1 || moves.length > 0)) {
        // Keep at least atlas 0 if there are no moves and it's the only one
        if (i === 0 && remainingUsedCount.every((c) => c === 0)) continue;
        emptyAtlasesToRemove.push(atlases[i]);
      }
    }

    if (!moves.length && !emptyAtlasesToRemove.length) {
      return { moved: 0, removedAtlases: 0 };
    }

    const affectedCubesSet = new Set();
    const touchedAtlasesSet = new Set(emptyAtlasesToRemove);
    for (const m of moves) {
      touchedAtlasesSet.add(m.srcAtlas);
      touchedAtlasesSet.add(m.dstAtlas);
      for (const ref of m.refs) affectedCubesSet.add(ref.cube);
    }
    const affectedCubes = Array.from(affectedCubesSet);
    const touchedAtlases = Array.from(touchedAtlasesSet);

    if (useUndo) {
      Undo.initEdit({
        elements: affectedCubes,
        textures: touchedAtlases,
        texture_order: emptyAtlasesToRemove.length > 0,
        bitmap: true,
      });
    }

    // Snapshot source tile pixels before mutating any canvas
    const srcCtxCache = new Map();
    const getCachedCtx = (atlas) => {
      if (!srcCtxCache.has(atlas.uuid)) srcCtxCache.set(atlas.uuid, getAtlasContext(atlas));
      return srcCtxCache.get(atlas.uuid);
    };

    const clearsByAtlas = new Map();
    const restoresByAtlas = new Map();
    const pushMap = (map, atlas, item) => {
      if (!map.has(atlas)) map.set(atlas, []);
      map.get(atlas).push(item);
    };

    for (const m of moves) {
      const srcCtx = getCachedCtx(m.srcAtlas);
      const srcDims = getTextureUvDimensions(m.srcAtlas);
      const dstDims = getTextureUvDimensions(m.dstAtlas);
      const srcRect = TriCube.computeAtlasTileRect(
        m.srcTileIdx,
        TRI_ATLAS_GRID,
        TRI_ATLAS_PX,
        TRI_ATLAS_PAD,
        srcDims.uvW,
        srcDims.uvH
      );
      const dstRect = TriCube.computeAtlasTileRect(
        m.dstTileIdx,
        TRI_ATLAS_GRID,
        TRI_ATLAS_PX,
        TRI_ATLAS_PAD,
        dstDims.uvW,
        dstDims.uvH
      );

      if (srcCtx) {
        const imageData = srcCtx.getImageData(
          srcRect.px,
          srcRect.py,
          srcRect.tileSize,
          srcRect.tileSize
        );
        pushMap(restoresByAtlas, m.dstAtlas, { rect: dstRect, imageData });
        pushMap(clearsByAtlas, m.srcAtlas, srcRect);
      }

      clearedTileBackup.delete(`${m.srcAtlas.uuid}:${m.srcTileIdx}`);
      clearedTileBackup.delete(`${m.dstAtlas.uuid}:${m.dstTileIdx}`);

      for (const ref of m.refs) {
        const nextUv = TriCube.remapFaceUvBetweenTiles(ref.face.uv, srcRect.uv, dstRect.uv);
        if (typeof ref.face.extend === 'function') {
          ref.face.extend({
            texture: m.dstAtlas.uuid,
            uv: nextUv,
          });
        } else {
          ref.face.texture = m.dstAtlas.uuid;
          ref.face.uv = nextUv;
        }
      }
    }

    // Apply pixel updates to every touched surviving atlas
    const removeSet = new Set(emptyAtlasesToRemove);
    for (const atlas of touchedAtlases) {
      if (removeSet.has(atlas)) continue;
      const toClear = clearsByAtlas.get(atlas) || [];
      const toRestore = restoresByAtlas.get(atlas) || [];
      if (toClear.length || toRestore.length) {
        applyAtlasTileMutations(atlas, toClear, toRestore);
      }
    }

    // Remove now-empty atlases
    for (const atlas of emptyAtlasesToRemove) {
      for (let idx = 0; idx < totalTiles; idx++) {
        clearedTileBackup.delete(`${atlas.uuid}:${idx}`);
      }
      if (typeof atlas.remove === 'function') {
        atlas.remove(true);
      } else if (typeof Texture !== 'undefined' && Array.isArray(Texture.all)) {
        const i = Texture.all.indexOf(atlas);
        if (i !== -1) Texture.all.splice(i, 1);
      }
    }

    // Refresh all remapped cubes
    for (const cube of affectedCubes) {
      syncTriFillFaceMaterials(cube);
    }
    if (typeof Canvas !== 'undefined' && typeof Canvas.updateView === 'function' && affectedCubes.length) {
      Canvas.updateView({
        elements: affectedCubes,
        element_aspects: { faces: true, uv: true },
      });
    }

    if (useUndo) {
      const remainingTouched = touchedAtlases.filter((a) => !removeSet.has(a));
      Undo.finishEdit('Compact Tri-Fill atlases', {
        elements: affectedCubes,
        textures: remainingTouched,
        texture_order: emptyAtlasesToRemove.length > 0,
        bitmap: true,
      });
    }

    return {
      moved: moves.length,
      removedAtlases: emptyAtlasesToRemove.length,
      affectedCubes: affectedCubes.length,
    };
  } finally {
    isBakingTriFill = false;
  }
}

/**
 * Paint the binary-masked triangle into tileRect on ctx using sampled source pixels.
 */
function paintTriangleIntoTile(ctx, tileRect, mask, samplePixels) {
  const size = tileRect.innerSize;
  const fallback = averageOpaqueColor(samplePixels);
  const imgData = ctx.createImageData(size, size);
  const out = imgData.data;

  // Clear entire tile (including 1px padding) to full transparency
  ctx.clearRect(tileRect.px, tileRect.py, tileRect.tileSize, tileRect.tileSize);

  for (let i = 0; i < size * size; i++) {
    const off = i * 4;
    if (!mask[i]) {
      out[off] = 0;
      out[off + 1] = 0;
      out[off + 2] = 0;
      out[off + 3] = 0;
      continue;
    }
    if (samplePixels && samplePixels[off + 3] > 20) {
      out[off] = samplePixels[off];
      out[off + 1] = samplePixels[off + 1];
      out[off + 2] = samplePixels[off + 2];
      out[off + 3] = 255;
    } else {
      out[off] = fallback[0];
      out[off + 1] = fallback[1];
      out[off + 2] = fallback[2];
      out[off + 3] = 255;
    }
  }

  ctx.putImageData(imgData, tileRect.innerPx, tileRect.innerPy);
}

/**
 * Write the rasterized triangle into the shared atlas Texture and return { texture, uv, tileIndex }.
 */
function bakeTriangleToAtlas(uvTri, picks, onReadyRefresh) {
  if (typeof document === 'undefined' || typeof Texture === 'undefined') return null;

  const slot = findOrReserveAtlasSlot();
  const { uvW, uvH } = getTextureUvDimensions(slot.tex);
  const tileRect = TriCube.computeAtlasTileRect(
    slot.tileIndex,
    TRI_ATLAS_GRID,
    TRI_ATLAS_PX,
    TRI_ATLAS_PAD,
    uvW,
    uvH
  );

  const mask = TriCube.rasterizeTriangleMask(uvTri, tileRect.innerSize, tileRect.innerSize, 0.5);
  const samplePixels = sampleSourcePicksPixels(picks, tileRect.innerSize, tileRect.innerSize);

  if (slot.isNew) {
    const canvas = document.createElement('canvas');
    canvas.width = TRI_ATLAS_PX;
    canvas.height = TRI_ATLAS_PX;
    const ctx = canvas.getContext('2d');
    paintTriangleIntoTile(ctx, tileRect, mask, samplePixels);
    const dataUrl = canvas.toDataURL('image/png');

    const tex = new Texture({
      name: slot.name,
      width: TRI_ATLAS_PX,
      height: TRI_ATLAS_PX,
      saved: false,
      internal: true,
    });
    tex._triFillCanvas = canvas;
    tex.fromDataURL(dataUrl);
    tex.add(false);

    // Ensure tex.canvas has the pixels synchronously so Undo.finishEdit snapshots the exact bitmap
    if (tex.canvas && typeof tex.canvas.getContext === 'function') {
      try {
        tex.canvas.width = TRI_ATLAS_PX;
        tex.canvas.height = TRI_ATLAS_PX;
        const tctx = tex.canvas.getContext('2d');
        tctx.clearRect(0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
        tctx.drawImage(canvas, 0, 0);
      } catch (_) {}
    }

    // Recompute UV if texture UV dimensions differ after add()
    const dimsAfter = getTextureUvDimensions(tex);
    const finalRect = TriCube.computeAtlasTileRect(
      slot.tileIndex,
      TRI_ATLAS_GRID,
      TRI_ATLAS_PX,
      TRI_ATLAS_PAD,
      dimsAfter.uvW,
      dimsAfter.uvH
    );

    if (typeof onReadyRefresh === 'function') {
      if (tex.img && !tex.img.complete) {
        const prevOnload = tex.img.onload;
        tex.img.onload = function (...args) {
          if (typeof prevOnload === 'function') prevOnload.apply(this, args);
          try {
            onReadyRefresh(tex);
          } catch (_) {}
        };
      } else {
        setTimeout(() => {
          try {
            onReadyRefresh(tex);
          } catch (_) {}
        }, 0);
      }
    }

    return {
      texture: tex,
      uv: finalRect.uv,
      tileIndex: slot.tileIndex,
      atlasName: tex.name,
      isNewAtlas: true,
    };
  }

  const tex = slot.tex;
  clearedTileBackup.delete(`${tex.uuid}:${slot.tileIndex}`);
  if (typeof tex.edit === 'function') {
    tex.edit(
      (canvas) => {
        if (canvas.width !== TRI_ATLAS_PX || canvas.height !== TRI_ATLAS_PX) {
          const resized = document.createElement('canvas');
          resized.width = TRI_ATLAS_PX;
          resized.height = TRI_ATLAS_PX;
          const rctx = resized.getContext('2d');
          rctx.drawImage(canvas, 0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
          paintTriangleIntoTile(rctx, tileRect, mask, samplePixels);
          tex._triFillCanvas = resized;
          return resized;
        }
        const ctx = canvas.getContext('2d');
        paintTriangleIntoTile(ctx, tileRect, mask, samplePixels);
        tex._triFillCanvas = canvas;
      },
      { no_undo: true }
    );
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = TRI_ATLAS_PX;
    canvas.height = TRI_ATLAS_PX;
    const ctx = canvas.getContext('2d');
    const drawable = getTextureDrawable(tex);
    if (drawable) ctx.drawImage(drawable, 0, 0, TRI_ATLAS_PX, TRI_ATLAS_PX);
    paintTriangleIntoTile(ctx, tileRect, mask, samplePixels);
    tex._triFillCanvas = canvas;
    tex.updateSource?.(canvas.toDataURL('image/png'));
    tex.updateMaterial?.();
  }

  return {
    texture: tex,
    uv: tileRect.uv,
    tileIndex: slot.tileIndex,
    atlasName: tex.name,
    isNewAtlas: false,
  };
}

function stripToSingleFace(cube, visibleKey) {
  if (!cube?.faces || !visibleKey) return false;

  cube.autouv = 0;
  if (cube.box_uv && typeof cube.setUVMode === 'function') {
    cube.setUVMode(false);
  } else {
    cube.box_uv = false;
  }

  for (const key of TriCube.FACE_KEYS) {
    markFaceRemoved(cube.faces[key]);
  }

  const visible = cube.faces[visibleKey];
  if (!visible) return false;

  visible.enabled = true;
  visible.cullface = '';
  visible.rotation = 0;
  visible.uv = [0, 0, 16, 16];

  return true;
}

function syncTriFillGeometry(cube) {
  if (!cube) return;

  cube.preview_controller?.updateTransform?.(cube);
  cube.preview_controller?.updateGeometry?.(cube);
  const mesh = getCubeSceneObject(cube);
  if (typeof Canvas !== 'undefined') {
    if (typeof Canvas.adaptObjectPosition === 'function') {
      Canvas.adaptObjectPosition(cube, mesh);
    }
    if (typeof Canvas.adaptObjectFaceGeo === 'function') {
      Canvas.adaptObjectFaceGeo(cube);
    }
  }
}

function syncTriFillFaceMaterials(cube) {
  if (!cube) return;

  const mesh = getCubeSceneObject(cube);
  if (typeof Canvas !== 'undefined' && typeof Canvas.adaptObjectFaces === 'function' && mesh) {
    Canvas.adaptObjectFaces(cube, mesh);
  }
  cube.preview_controller?.updateFaces?.(cube);
  cube.preview_controller?.updateUV?.(cube);
  try {
    Preview?.selected?.render?.();
  } catch (_) {}
}

function applyTriFillFace(cube, picks, result) {
  if (!cube?.faces || !result?.basis?.w) return false;

  isBakingTriFill = true;
  try {
    syncTriFillGeometry(cube);

    const visibleKey = findFaceTowardCamera(cube, result.basis.w);
    if (!visibleKey) {
      console.warn('[Tri-Fill] Could not resolve camera-facing face from world normals.');
      return false;
    }

    if (!stripToSingleFace(cube, visibleKey)) return false;

    // Compute exact triangle UV coords from the placed cube's actual visible face corners
    const verts = cube.getGlobalVertexPositions?.();
    const cornerIdxs = FACE_UV_CORNER_INDICES[visibleKey];
    let uvTri = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    if (verts?.length === 8 && cornerIdxs && result.triangle?.length === 3) {
      const faceCorners = cornerIdxs.map((i) => verts[i]);
      const projected = TriCube.projectTriangleToFaceUV(result.triangle, faceCorners);
      if (projected) uvTri = projected;
    }

    const baked = bakeTriangleToAtlas(uvTri, picks, () => {
      markHiddenFaces(cube, visibleKey);
      syncTriFillFaceMaterials(cube);
    });

    if (baked?.texture) {
      const dstFace = cube.faces[visibleKey];
      if (typeof dstFace.extend === 'function') {
        dstFace.extend({
          enabled: true,
          texture: baked.texture.uuid,
          cullface: '',
          rotation: 0,
          uv: baked.uv.slice(),
        });
      } else {
        dstFace.enabled = true;
        dstFace.texture = baked.texture.uuid;
        dstFace.cullface = '';
        dstFace.rotation = 0;
        dstFace.uv = baked.uv.slice();
      }
    }

    markHiddenFaces(cube, visibleKey);
    syncTriFillFaceMaterials(cube);
    markHiddenFaces(cube, visibleKey);

    const exportable = countExportableFaces(cube);
    if (typeof console !== 'undefined') {
      console.log(
        `[Tri-Fill] visible=${visibleKey}, exportable=${exportable}, atlas=${baked?.atlasName || 'none'} tile=${baked?.tileIndex ?? -1}`
      );
    }

    return {
      ok: exportable === 1,
      visibleKey,
      texture: baked?.texture || null,
      atlasName: baked?.atlasName || null,
      tileIndex: baked?.tileIndex ?? -1,
      isNewAtlas: !!baked?.isNewAtlas,
    };
  } finally {
    isBakingTriFill = false;
  }
}

let compactAtlasAction = null;

function onFinishedEditCleanup() {
  try {
    const rec = reconcileTriFillAtlases({ allowClear: true, allowRestore: false });
    if (rec.cleared > 0 && getAllTriFillAtlases().length > 1) {
      const comp = compactTriFillAtlases({ useUndo: true });
      if ((comp.moved > 0 || comp.removedAtlases > 0) && typeof console !== 'undefined') {
        console.log(
          `[Tri-Fill] Auto-compacted ${comp.moved} tile(s), removed ${comp.removedAtlases} empty atlas(es)`
        );
      }
    }
  } catch (err) {
    console.warn('[Tri-Fill] Atlas cleanup error:', err);
  }
}

function onUndoRedoReconcile() {
  try {
    reconcileTriFillAtlases({ allowClear: true, allowRestore: true });
  } catch (err) {
    console.warn('[Tri-Fill] Atlas undo/redo reconcile error:', err);
  }
}

function registerTriFillAtlasCleanup() {
  if (typeof Blockbench !== 'undefined' && typeof Blockbench.on === 'function') {
    Blockbench.on('finished_edit', onFinishedEditCleanup);
    Blockbench.on('undo', onUndoRedoReconcile);
    Blockbench.on('redo', onUndoRedoReconcile);
  }

  if (typeof Action === 'function' && typeof MenuBar !== 'undefined' && MenuBar?.menus?.tools) {
    compactAtlasAction = new Action('compact_tri_fill_atlases', {
      name: 'Compact Tri-Fill Atlases',
      description:
        'Pack Tri-Fill triangle tiles from later atlases into open slots on earlier atlases and remove empty atlases.',
      icon: 'compress',
      category: 'tools',
      click() {
        const rec = reconcileTriFillAtlases({ allowClear: true, allowRestore: false });
        const comp = compactTriFillAtlases({ useUndo: true });
        let msg;
        if (comp.moved > 0 || comp.removedAtlases > 0) {
          msg = `Tri-Fill: moved ${comp.moved} tile${comp.moved === 1 ? '' : 's'} and removed ${comp.removedAtlases} empty atlas${comp.removedAtlases === 1 ? '' : 'es'}`;
        } else if (rec.cleared > 0) {
          msg = `Tri-Fill: cleared ${rec.cleared} unused atlas slot${rec.cleared === 1 ? '' : 's'}`;
        } else {
          msg = 'Tri-Fill: atlases are already compact';
        }
        if (typeof Blockbench !== 'undefined') {
          Blockbench.setStatusBarText?.(msg);
          Blockbench.showQuickMessage?.(msg, 2500);
        }
      },
    });
    MenuBar.menus.tools.addAction(compactAtlasAction);
  }
}

function unregisterTriFillAtlasCleanup() {
  clearedTileBackup.clear();
  if (compactAtlasAction) {
    try {
      compactAtlasAction.delete();
    } catch (_) {}
    compactAtlasAction = null;
  }
  if (typeof Blockbench === 'undefined' || typeof Blockbench.removeListener !== 'function') return;
  try {
    Blockbench.removeListener('finished_edit', onFinishedEditCleanup);
  } catch (_) {}
  try {
    Blockbench.removeListener('undo', onUndoRedoReconcile);
  } catch (_) {}
  try {
    Blockbench.removeListener('redo', onUndoRedoReconcile);
  } catch (_) {}
}

function createTriangleFillFromResult(result, parent, picks) {
  return TriCube.createCubeFromResult(result, parent, picks, {
    cubeName: 'tri_fill',
    skipAppearanceCopy: true,
    skipSelect: true,
    cubeInit: { autouv: 0, box_uv: false },
  });
}

function registerTriFillUv(TriCube) {
  TriCube.LOCAL_FACE_NORMALS = LOCAL_FACE_NORMALS;
  TriCube.FACE_UV_CORNER_INDICES = FACE_UV_CORNER_INDICES;
  TriCube.getCameraDisplayPosition = getCameraDisplayPosition;
  TriCube.findFaceTowardCamera = findFaceTowardCamera;
  TriCube.peekTriFillAtlasSlot = findOrReserveAtlasSlot;
  TriCube.reconcileTriFillAtlases = reconcileTriFillAtlases;
  TriCube.compactTriFillAtlases = compactTriFillAtlases;
  TriCube.registerTriFillAtlasCleanup = registerTriFillAtlasCleanup;
  TriCube.unregisterTriFillAtlasCleanup = unregisterTriFillAtlasCleanup;
  TriCube.applyTriFillFace = applyTriFillFace;
  TriCube.syncTriFillGeometry = syncTriFillGeometry;
  TriCube.syncTriFillFaceMaterials = syncTriFillFaceMaterials;
  TriCube.createTriangleFillFromResult = createTriangleFillFromResult;
}
