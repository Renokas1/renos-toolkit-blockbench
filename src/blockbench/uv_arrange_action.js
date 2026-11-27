/**
 * 1-click "Arrange Selected Face UVs" action in the UV toolbar & Tools menu.
 * Projects selected cube faces from the current view into UV space so their UV boxes
 * match their 3D layout (relative positions, proportional sizes, and best 0/90/180/270 rotation).
 */
function registerUvArrangeAction(TriCube) {
  let action = null;
  let attachedToolbar = null;

  function getUvToolbar() {
    if (typeof Toolbars !== 'undefined' && Toolbars) {
      if (Toolbars.main_uv) return Toolbars.main_uv;
      if (Toolbars.uv_editor) return Toolbars.uv_editor;
      for (const key of Object.keys(Toolbars)) {
        if (key.includes('uv') && Toolbars[key]) return Toolbars[key];
      }
    }
    if (typeof UVEditor !== 'undefined' && UVEditor?.bar) return UVEditor.bar;
    return null;
  }

  function getCameraBasis() {
    if (typeof THREE === 'undefined' || !Preview?.selected?.camera) return {};
    const cam = Preview.selected.camera;
    cam.updateMatrixWorld?.(true);
    const q = new THREE.Quaternion();
    cam.getWorldQuaternion(q);

    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize();
    return {
      cameraDir: [dir.x, dir.y, dir.z],
      cameraUp: [up.x, up.y, up.z],
      cameraRight: [right.x, right.y, right.z],
    };
  }

  function resolveCameraFacingFaceKey(cube) {
    if (!cube?.faces) return null;
    const camPos = TriCube.getCameraDisplayPosition?.();
    const verts = cube.getGlobalVertexPositions?.();
    if (!verts || verts.length !== 8) return null;

    const center = TriCube.scale(
      verts.reduce((acc, v) => TriCube.add(acc, v), [0, 0, 0]),
      1 / 8
    );
    const toCam = camPos ? TriCube.normalize(TriCube.sub(camPos, center)) : null;
    if (!toCam) return 'north';

    let bestKey = null;
    let bestDot = -Infinity;
    for (const key of TriCube.FACE_KEYS || ['north', 'south', 'east', 'west', 'up', 'down']) {
      const face = cube.faces[key];
      if (!face || face.enabled === false) continue;
      const geo = TriCube.getFaceGeometryFromVerts?.(verts, key);
      if (!geo?.normal) continue;
      const d = TriCube.dot(geo.normal, toCam);
      if (d > bestDot) {
        bestDot = d;
        bestKey = key;
      }
    }
    return bestKey;
  }

  function findCubeByUuid(uuid) {
    if (typeof Cube === 'undefined' || !Array.isArray(Cube.all)) return null;
    return Cube.all.find((c) => c.uuid === uuid) || null;
  }

  /**
   * Collect all currently selected { cube, faceKey, face } entries across Blockbench's
   * multi-face UV selection (or fall back to the camera-facing face of each selected cube).
   */
  function getSelectedCubeFaces() {
    const out = [];
    const seen = new Set();
    const addFace = (cube, faceKey) => {
      if (!cube?.faces || !faceKey) return;
      const face = cube.faces[faceKey];
      if (!face || face.enabled === false) return;
      const id = `${cube.uuid || cube.name}:${faceKey}`;
      if (seen.has(id)) return;
      seen.add(id);
      out.push({ cube, faceKey, face });
    };

    const selectedCubes =
      typeof Cube !== 'undefined' && Array.isArray(Cube.selected) ? Cube.selected : [];

    // 1. Blockbench 4.9+/5.x per-cube selected faces helper
    if (typeof UVEditor !== 'undefined' && typeof UVEditor.getSelectedFaces === 'function') {
      for (const cube of selectedCubes) {
        try {
          const keys = UVEditor.getSelectedFaces(cube);
          if (Array.isArray(keys)) {
            for (const key of keys) addFace(cube, key);
          }
        } catch (_) {}
      }
    }

    // 2. Direct selected_faces map on UVEditor or Project
    if (!out.length) {
      const faceMap =
        (typeof UVEditor !== 'undefined' && UVEditor?.selected_faces) ||
        (typeof Project !== 'undefined' && Project?.selected_faces) ||
        null;
      if (faceMap && typeof faceMap === 'object') {
        for (const [uuid, keys] of Object.entries(faceMap)) {
          if (!Array.isArray(keys) || !keys.length) continue;
          const cube = selectedCubes.find((c) => c.uuid === uuid) || findCubeByUuid(uuid);
          if (!cube) continue;
          for (const key of keys) addFace(cube, key);
        }
      }
    }

    // 3. Legacy single active UVEditor.face on selected cubes (only if 1 cube, or multiple)
    if (!out.length && typeof UVEditor !== 'undefined' && typeof UVEditor.face === 'string') {
      if (selectedCubes.length === 1) {
        addFace(selectedCubes[0], UVEditor.face);
      }
    }

    // 4. Fallback: camera-facing face of each selected cube
    if (!out.length && selectedCubes.length) {
      for (const cube of selectedCubes) {
        const key = resolveCameraFacingFaceKey(cube);
        if (key) addFace(cube, key);
      }
    }

    return out;
  }

  function resolveUvDimensions(faceItems) {
    for (const item of faceItems) {
      const tex =
        typeof item.face.getTexture === 'function' ? item.face.getTexture() : null;
      if (tex) {
        const uvW = (typeof tex.getUVWidth === 'function' ? tex.getUVWidth() : null) || 16;
        const uvH = (typeof tex.getUVHeight === 'function' ? tex.getUVHeight() : null) || 16;
        return { uvWidth: uvW, uvHeight: uvH };
      }
    }
    const uvW = (typeof Project !== 'undefined' && Project?.texture_width) || 16;
    const uvH = (typeof Project !== 'undefined' && Project?.texture_height) || 16;
    return { uvWidth: uvW, uvHeight: uvH };
  }

  function runArrangeSelectedFaceUvs() {
    const selectedFaces = getSelectedCubeFaces();
    if (!selectedFaces.length) {
      const msg = 'Arrange UVs: select the faces (or cubes) you want to arrange first';
      Blockbench?.setStatusBarText?.(msg);
      Blockbench?.showQuickMessage?.(msg, 2200);
      return;
    }

    const descriptors = [];
    const validItems = [];
    const cornerMap = TriCube.FACE_UV_CORNER_INDICES || {
      south: [5, 0, 2, 7],
      north: [1, 4, 6, 3],
      east: [0, 1, 3, 2],
      west: [4, 5, 7, 6],
      up: [4, 1, 0, 5],
      down: [7, 2, 3, 6],
    };

    for (const item of selectedFaces) {
      const verts = item.cube.getGlobalVertexPositions?.();
      const idxs = cornerMap[item.faceKey];
      if (!verts || verts.length !== 8 || !idxs) continue;
      const corners = idxs.map((i) => verts[i].slice());
      const geo = TriCube.getFaceGeometryFromVerts?.(verts, item.faceKey);
      descriptors.push({
        corners,
        normal: geo?.normal || null,
      });
      validItems.push(item);
    }

    if (!descriptors.length) {
      Blockbench?.showQuickMessage?.('Arrange UVs: could not read selected face geometry', 2200);
      return;
    }

    const { uvWidth, uvHeight } = resolveUvDimensions(validItems);
    const camBasis = getCameraBasis();
    const layout = TriCube.computeSpatialUvLayout(descriptors, {
      uvWidth,
      uvHeight,
      margin: 0.5,
      ...camBasis,
    });

    if (!layout.valid) {
      Blockbench?.showQuickMessage?.(`Arrange UVs: ${layout.error}`, 2200);
      return;
    }

    const affectedCubes = Array.from(new Set(validItems.map((it) => it.cube)));
    Undo.initEdit({ elements: affectedCubes, uv_only: true });

    for (const cube of affectedCubes) {
      cube.autouv = 0;
      if (cube.box_uv && typeof cube.setUVMode === 'function') {
        cube.setUVMode(false);
      } else {
        cube.box_uv = false;
      }
    }

    for (const p of layout.placements) {
      const item = validItems[p.index];
      if (!item?.face) continue;
      if (typeof item.face.extend === 'function') {
        item.face.extend({
          uv: p.uv.slice(),
          rotation: p.rotation,
        });
      } else {
        item.face.uv = p.uv.slice();
        item.face.rotation = p.rotation;
      }
    }

    for (const cube of affectedCubes) {
      cube.preview_controller?.updateUV?.(cube);
    }

    Canvas.updateView({
      elements: affectedCubes,
      element_aspects: { uv: true },
    });

    try {
      UVEditor?.displayUV?.();
      UVEditor?.loadData?.();
    } catch (_) {}
    if (typeof TickUpdates !== 'undefined') {
      TickUpdates.main_uv = true;
    }

    Undo.finishEdit('Arrange selected face UVs');

    const msg = `Arranged UV for ${layout.placements.length} face${layout.placements.length === 1 ? '' : 's'} from view`;
    Blockbench?.setStatusBarText?.(msg);
    Blockbench?.showQuickMessage?.(msg, 2000);
  }

  function attachToToolbar() {
    const toolbar = getUvToolbar();
    if (!toolbar || !action) return false;
    const already =
      Array.isArray(toolbar.children) &&
      toolbar.children.some((c) => c === action || c === action.id || c?.id === action.id);
    if (!already) {
      if (typeof toolbar.add === 'function') {
        toolbar.add(action);
      } else if (Array.isArray(toolbar.children)) {
        toolbar.children.push(action);
        toolbar.update?.();
      }
    }
    attachedToolbar = toolbar;
    return true;
  }

  TriCube.runArrangeSelectedFaceUvs = runArrangeSelectedFaceUvs;

  TriCube.registerUvArrangeActionUi = function registerUvArrangeActionUi() {
    if (typeof Action !== 'function') return null;

    action = new Action('arrange_selected_face_uvs', {
      name: 'Arrange Selected Face UVs',
      description:
        'Project and arrange the selected faces in UV space to closely match their 3D layout for easy painting (auto-rotates faces 0/90/180/270 deg).',
      icon: 'dashboard',
      category: 'uv',
      click() {
        runArrangeSelectedFaceUvs();
      },
    });

    if (typeof MenuBar !== 'undefined' && MenuBar?.menus?.tools) {
      MenuBar.menus.tools.addAction(action);
    }

    if (!attachToToolbar() && typeof setTimeout === 'function') {
      setTimeout(() => {
        try {
          attachToToolbar();
        } catch (_) {}
      }, 250);
    }

    return action;
  };

  TriCube.unregisterUvArrangeActionUi = function unregisterUvArrangeActionUi() {
    if (attachedToolbar && action) {
      try {
        attachedToolbar.remove?.(action);
      } catch (_) {}
      attachedToolbar = null;
    }
    if (action) {
      try {
        action.delete?.();
      } catch (_) {}
      action = null;
    }
  };
}
