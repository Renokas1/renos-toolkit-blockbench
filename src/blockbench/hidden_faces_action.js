/**
 * Tools -> Remove Hidden Faces:
 * Finds all faces on visible cubes that are impossible to see (buried inside solid opaque
 * cubes or completely sealed inside an opaque shell), removes them cleanly (texture = null,
 * enabled = false), reports the count, and supports single-step Ctrl+Z Undo.
 */
function registerHiddenFacesAction(TriCube) {
  let action = null;

  function faceIsActive(face) {
    if (!face) return false;
    if (face.enabled === false) return false;
    if (face.texture === null) return false;
    return true;
  }

  function resolveFaceTexture(face) {
    if (!face) return null;
    if (typeof face.getTexture === 'function') {
      const t = face.getTexture();
      if (t) return t;
    }
    if (face.texture && typeof face.texture === 'object' && face.texture.uuid) {
      return face.texture;
    }
    if (typeof face.texture === 'string' && typeof Texture !== 'undefined' && Array.isArray(Texture.all)) {
      return Texture.all.find((t) => t.uuid === face.texture) || null;
    }
    return null;
  }

  function getDrawable(tex) {
    if (!tex) return null;
    if (tex.canvas && tex.canvas.width > 0 && tex.canvas.height > 0) return tex.canvas;
    if (tex.img && (tex.img.naturalWidth > 0 || tex.img.width > 0)) return tex.img;
    return null;
  }

  function faceHasTransparency(face, cache) {
    const tex = resolveFaceTexture(face);
    if (!tex) return false; // Untextured solid modeling cubes count as opaque

    const uvKey = Array.isArray(face.uv) ? face.uv.map((n) => Math.round(n * 100)).join(',') : 'all';
    const cacheKey = `${tex.uuid}:${uvKey}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);

    const drawable = getDrawable(tex);
    if (!drawable || typeof document === 'undefined') {
      cache.set(cacheKey, false);
      return false;
    }

    const srcW = drawable.naturalWidth || drawable.width;
    const srcH = drawable.naturalHeight || drawable.height;
    if (!srcW || !srcH) {
      cache.set(cacheKey, false);
      return false;
    }

    const uvW =
      (typeof tex.getUVWidth === 'function' ? tex.getUVWidth() : null) ||
      (typeof Project !== 'undefined' && Project?.texture_width) ||
      16;
    const uvH =
      (typeof tex.getUVHeight === 'function' ? tex.getUVHeight() : null) ||
      (typeof Project !== 'undefined' && Project?.texture_height) ||
      16;

    const rect =
      face.uv && face.uv.length >= 4 && typeof TriCube.computeSourceUvPixelRect === 'function'
        ? TriCube.computeSourceUvPixelRect(face.uv, uvW, uvH, srcW, srcH)
        : { x: 0, y: 0, width: srcW, height: srcH };

    if (!rect) {
      cache.set(cacheKey, false);
      return false;
    }

    try {
      let data = null;
      if (typeof drawable.getContext === 'function') {
        data = drawable.getContext('2d').getImageData(rect.x, rect.y, rect.width, rect.height).data;
      } else {
        const tmp = document.createElement('canvas');
        tmp.width = srcW;
        tmp.height = srcH;
        const ctx = tmp.getContext('2d');
        ctx.drawImage(drawable, 0, 0, srcW, srcH);
        data = ctx.getImageData(rect.x, rect.y, rect.width, rect.height).data;
      }

      let hasAlpha = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          hasAlpha = true;
          break;
        }
      }
      cache.set(cacheKey, hasAlpha);
      return hasAlpha;
    } catch (_) {
      cache.set(cacheKey, false);
      return false;
    }
  }

  function isCubeOpaqueOccluder(cube, alphaCache) {
    if (!cube || cube.visibility === false || cube.export === false) return false;
    if (!cube.from || !cube.to) return false;
    const sx = Math.abs(cube.to[0] - cube.from[0]);
    const sy = Math.abs(cube.to[1] - cube.from[1]);
    const sz = Math.abs(cube.to[2] - cube.from[2]);
    if (sx < 0.001 || sy < 0.001 || sz < 0.001) return false;

    const keys = TriCube.FACE_KEYS || ['north', 'south', 'east', 'west', 'up', 'down'];
    let activeCount = 0;
    for (const key of keys) {
      const face = cube.faces?.[key];
      if (!faceIsActive(face)) continue;
      activeCount++;
      if (faceHasTransparency(face, alphaCache)) return false;
    }

    return activeCount > 0;
  }

  function runRemoveHiddenFaces() {
    if (typeof Cube === 'undefined' || !Array.isArray(Cube.all) || !Cube.all.length) {
      const msg = 'Remove Hidden Faces: no cubes in project';
      Blockbench?.setStatusBarText?.(msg);
      Blockbench?.showQuickMessage?.(msg, 2000);
      return { removedFaces: 0, affectedCubes: 0 };
    }

    const keys = TriCube.FACE_KEYS || ['north', 'south', 'east', 'west', 'up', 'down'];
    const alphaCache = new Map();
    const visibleCubes = Cube.all.filter((c) => c && c.visibility !== false);
    const descriptors = [];

    for (const cube of visibleCubes) {
      const verts = cube.getGlobalVertexPositions?.();
      if (!verts || verts.length !== 8) continue;

      const enabledFaces = keys.filter((k) => faceIsActive(cube.faces?.[k]));
      descriptors.push({
        id: cube.uuid || cube,
        cube,
        verts: verts.map((v) => [v[0], v[1], v[2]]),
        enabledFaces,
        opaqueOccluder: isCubeOpaqueOccluder(cube, alphaCache),
      });
    }

    const hidden = TriCube.findHiddenFaces(descriptors);
    if (!hidden.length) {
      const msg = 'Remove Hidden Faces: no hidden faces found';
      Blockbench?.setStatusBarText?.(msg);
      Blockbench?.showQuickMessage?.(msg, 2200);
      return { removedFaces: 0, affectedCubes: 0 };
    }

    const affectedSet = new Set();
    for (const h of hidden) {
      affectedSet.add(descriptors[h.cubeIndex].cube);
    }
    const affectedCubes = Array.from(affectedSet);

    Undo.initEdit({ elements: affectedCubes });

    for (const h of hidden) {
      const cube = descriptors[h.cubeIndex].cube;
      const face = cube.faces?.[h.faceKey];
      if (!face) continue;
      face.enabled = false;
      face.texture = null;
      face.cullface = '';
    }

    for (const cube of affectedCubes) {
      const mesh = cube.scene_object || cube.mesh || null;
      if (typeof Canvas !== 'undefined') {
        if (typeof Canvas.adaptObjectFaceGeo === 'function') Canvas.adaptObjectFaceGeo(cube);
        if (typeof Canvas.adaptObjectFaces === 'function' && mesh) Canvas.adaptObjectFaces(cube, mesh);
      }
      cube.preview_controller?.updateGeometry?.(cube);
      cube.preview_controller?.updateFaces?.(cube);
    }

    // Re-ensure texture stays null on removed faces (Java export omits face only when texture === null)
    for (const h of hidden) {
      const face = descriptors[h.cubeIndex].cube.faces?.[h.faceKey];
      if (!face) continue;
      face.enabled = false;
      face.texture = null;
      face.cullface = '';
    }

    try {
      UVEditor?.loadData?.();
      Preview?.selected?.render?.();
    } catch (_) {}
    if (typeof TickUpdates !== 'undefined') {
      TickUpdates.main_uv = true;
    }

    Undo.finishEdit(`Remove ${hidden.length} hidden face${hidden.length === 1 ? '' : 's'}`);

    const msg = `Removed ${hidden.length} hidden face${hidden.length === 1 ? '' : 's'} across ${affectedCubes.length} cube${affectedCubes.length === 1 ? '' : 's'} (Ctrl+Z to undo)`;
    Blockbench?.setStatusBarText?.(msg);
    Blockbench?.showQuickMessage?.(msg, 3000);
    if (typeof console !== 'undefined') console.log(`[Reno Toolkit] ${msg}`);

    return { removedFaces: hidden.length, affectedCubes: affectedCubes.length };
  }

  TriCube.runRemoveHiddenFaces = runRemoveHiddenFaces;

  TriCube.registerHiddenFacesActionUi = function registerHiddenFacesActionUi() {
    if (typeof Action !== 'function') return null;

    action = new Action('remove_hidden_faces', {
      name: 'Remove Hidden Faces',
      description:
        'Remove all cube faces that are completely covered by solid opaque geometry or sealed inside the model (undoable with Ctrl+Z).',
      icon: 'layers_clear',
      category: 'tools',
      click() {
        runRemoveHiddenFaces();
      },
    });

    if (typeof MenuBar !== 'undefined' && MenuBar?.menus?.tools) {
      MenuBar.menus.tools.addAction(action);
    }

    return action;
  };

  TriCube.unregisterHiddenFacesActionUi = function unregisterHiddenFacesActionUi() {
    if (action) {
      try {
        action.delete?.();
      } catch (_) {}
      action = null;
    }
  };
}
