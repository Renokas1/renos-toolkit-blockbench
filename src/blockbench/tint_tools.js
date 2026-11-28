/**
 * Tint Index (tintindex: 0 / clear) actions & interactive face-level Tint Face Tool.
 *
 * Blockbench Java Block convention:
 *  - face.tint = 0  -> exports "tintindex": 0
 *  - face.tint = -1 -> clears tintindex (omitted in JSON export)
 */
function registerTintTools(TriCube) {
  const TINT_SET = 0;
  const TINT_CLEAR = -1;

  let setCubesAction = null;
  let clearCubesAction = null;
  let setFacesAction = null;
  let clearFacesAction = null;
  let tintFaceTool = null;
  let attachedUvToolbar = null;
  let hoverFace = null;

  function faceKeys() {
    return TriCube.FACE_KEYS || ['north', 'south', 'east', 'west', 'up', 'down'];
  }

  function isFaceActive(face) {
    if (!face) return false;
    if (face.enabled === false) return false;
    if (face.texture === null) return false;
    return true;
  }

  function isFaceTinted(face) {
    return typeof face?.tint === 'number' && face.tint >= 0;
  }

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

  function findCubeByUuid(uuid) {
    if (typeof Cube === 'undefined' || !Array.isArray(Cube.all)) return null;
    return Cube.all.find((c) => c.uuid === uuid) || null;
  }

  /**
   * Collect explicitly selected faces from UVEditor / Project.
   */
  function getSelectedFacesOnly() {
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

    if (!out.length && typeof UVEditor !== 'undefined' && typeof UVEditor.face === 'string') {
      for (const cube of selectedCubes) {
        addFace(cube, UVEditor.face);
      }
    }

    return out;
  }

  /**
   * Apply tintValue (0 or -1) to a list of { cube, faceKey, face } items.
   * Wrapped in a single Undo step when `useUndo` is true.
   */
  function applyTintToFaceItems(faceItems, tintValue, options = {}) {
    const { useUndo = true, label = null } = options;
    const targets = [];
    for (const item of faceItems) {
      const face = item?.face;
      if (!face) continue;
      if (tintValue >= 0 && !isFaceActive(face)) continue;
      if (face.tint === tintValue) continue;
      targets.push(item);
    }

    if (!targets.length) {
      return { changedFaces: 0, affectedCubes: 0 };
    }

    const affectedCubes = Array.from(new Set(targets.map((t) => t.cube)));

    if (useUndo && typeof Undo !== 'undefined') {
      Undo.initEdit({ elements: affectedCubes, uv_only: true });
    }

    for (const t of targets) {
      if (typeof t.face.extend === 'function') {
        t.face.extend({ tint: tintValue });
      } else {
        t.face.tint = tintValue;
      }
    }

    // Refresh UV panel without running element_aspects.faces (which can restore null textures)
    if (typeof Canvas !== 'undefined' && typeof Canvas.updateView === 'function') {
      Canvas.updateView({
        elements: affectedCubes,
        element_aspects: { uv: true },
      });
    }
    try {
      UVEditor?.loadData?.();
      UVEditor?.displayUV?.();
    } catch (_) {}
    if (typeof TickUpdates !== 'undefined') {
      TickUpdates.main_uv = true;
    }

    if (useUndo && typeof Undo !== 'undefined') {
      const actionLabel =
        label || (tintValue >= 0 ? `Set tintindex ${tintValue}` : 'Clear tintindex');
      Undo.finishEdit(actionLabel);
    }

    return { changedFaces: targets.length, affectedCubes: affectedCubes.length };
  }

  /**
   * Apply tintValue (0 or -1) to all active faces (or all faces when clearing) of the given cubes.
   */
  function applyTintToCubes(cubes, tintValue, options = {}) {
    const items = [];
    for (const cube of cubes || []) {
      if (!cube?.faces) continue;
      for (const key of faceKeys()) {
        const face = cube.faces[key];
        if (!face) continue;
        if (tintValue >= 0 && !isFaceActive(face)) continue;
        items.push({ cube, faceKey: key, face });
      }
    }
    return applyTintToFaceItems(items, tintValue, options);
  }

  function notify(msg) {
    if (typeof Blockbench !== 'undefined') {
      Blockbench.setStatusBarText?.(msg);
      Blockbench.showQuickMessage?.(msg, 2200);
    }
  }

  function runCubeTintAction(tintValue) {
    const cubes = typeof Cube !== 'undefined' && Array.isArray(Cube.selected) ? Cube.selected : [];
    if (!cubes.length) {
      notify('Tint: select one or more cubes first');
      return;
    }
    const label =
      tintValue >= 0 ? 'Set tintindex 0 on selected cubes' : 'Clear tintindex on selected cubes';
    const res = applyTintToCubes(cubes, tintValue, { useUndo: true, label });
    if (!res.changedFaces) {
      notify(
        tintValue >= 0
          ? 'Tint: selected cubes already have tintindex 0'
          : 'Tint: selected cubes already have no tintindex'
      );
      return;
    }
    const verb = tintValue >= 0 ? 'Set tintindex 0 on' : 'Cleared tintindex on';
    notify(
      `${verb} ${res.changedFaces} face${res.changedFaces === 1 ? '' : 's'} across ${res.affectedCubes} cube${res.affectedCubes === 1 ? '' : 's'}`
    );
  }

  function runFaceTintAction(tintValue) {
    const faces = getSelectedFacesOnly();
    if (!faces.length) {
      notify('Tint: select one or more faces first');
      return;
    }
    const label =
      tintValue >= 0 ? 'Set tintindex 0 on selected faces' : 'Clear tintindex on selected faces';
    const res = applyTintToFaceItems(faces, tintValue, { useUndo: true, label });
    if (!res.changedFaces) {
      notify(
        tintValue >= 0
          ? 'Tint: selected face(s) already have tintindex 0'
          : 'Tint: selected face(s) already have no tintindex'
      );
      return;
    }
    const verb = tintValue >= 0 ? 'Set tintindex 0 on' : 'Cleared tintindex on';
    notify(`${verb} ${res.changedFaces} selected face${res.changedFaces === 1 ? '' : 's'}`);
  }

  // --- Interactive Tint Face Tool (live green overlay + click to toggle face tint) ---

  function isTintToolActive() {
    if (!tintFaceTool) return false;
    const selected = (typeof Toolbox !== 'undefined' && Toolbox.selected) || Tool.selected;
    return selected === tintFaceTool;
  }

  function collectAllTintedFaceCorners() {
    const out = [];
    if (typeof Cube === 'undefined' || !Array.isArray(Cube.all)) return out;
    const cornerMap = TriCube.FACE_UV_CORNER_INDICES || {
      south: [5, 0, 2, 7],
      north: [1, 4, 6, 3],
      east: [0, 1, 3, 2],
      west: [4, 5, 7, 6],
      up: [4, 1, 0, 5],
      down: [7, 2, 3, 6],
    };

    for (const cube of Cube.all) {
      if (!cube?.faces || cube.visibility === false) continue;
      let verts = null;
      for (const key of faceKeys()) {
        const face = cube.faces[key];
        if (!isFaceActive(face) || !isFaceTinted(face)) continue;
        if (!verts) {
          verts = cube.getGlobalVertexPositions?.();
          if (!verts || verts.length !== 8) break;
        }
        const idxs = cornerMap[key];
        if (!idxs) continue;
        out.push(idxs.map((i) => verts[i]));
      }
    }
    return out;
  }

  function syncTintOverlay() {
    TriCube.setTintOverlayFaces?.(collectAllTintedFaceCorners(), 0x33ff66);
    if (hoverFace?.corners) {
      const tinted = isFaceTinted(hoverFace.cube?.faces?.[hoverFace.face]);
      TriCube.setHighlightsPreview?.([
        {
          type: 'face',
          corners: hoverFace.corners,
          color: tinted ? 0xffaa33 : 0x44aaff,
        },
      ]);
    } else {
      TriCube.setHighlightsPreview?.(null);
    }
  }

  function exitToDefaultTool() {
    const fallback = BarItems['translate'] || BarItems['move_tool'] || BarItems['resize'];
    if (fallback?.select) fallback.select();
  }

  function onTintToolHover(ray) {
    if (!ray) {
      hoverFace = null;
      syncTintOverlay();
      return;
    }
    const facePick = TriCube.pickFaceFromRaycast?.(ray) || null;
    hoverFace = facePick;
    syncTintOverlay();

    if (!facePick) {
      Blockbench?.setStatusBarText?.(
        'Tint Face Tool: click face to toggle tintindex 0 | Shift+click = tint whole cube | Ctrl+click = clear whole cube'
      );
      return;
    }

    const face = facePick.cube?.faces?.[facePick.face];
    const stateLabel = isFaceTinted(face) ? `tintindex: ${face.tint}` : 'no tint';
    Blockbench?.setStatusBarText?.(
      `Tint Face Tool (${facePick.cube.name || 'cube'}.${facePick.face}: ${stateLabel}) — click = toggle face | Shift = tint cube | Ctrl = clear cube`
    );
  }

  function onTintToolClick(ray) {
    try {
      const facePick = (ray ? TriCube.pickFaceFromRaycast?.(ray) : null) || hoverFace;
      if (!facePick?.cube) {
        Blockbench?.setStatusBarText?.('Tint Face Tool: click a cube face');
        return;
      }

      const event = ray?.event;
      if (event?.shiftKey) {
        const res = applyTintToCubes([facePick.cube], TINT_SET, {
          useUndo: true,
          label: 'Set tintindex 0 on cube',
        });
        syncTintOverlay();
        Blockbench?.setStatusBarText?.(
          `Tint Face Tool: set tintindex 0 on "${facePick.cube.name || 'cube'}" (${res.changedFaces} faces)`
        );
        return;
      }

      if (event?.ctrlKey || event?.metaKey) {
        const res = applyTintToCubes([facePick.cube], TINT_CLEAR, {
          useUndo: true,
          label: 'Clear tintindex on cube',
        });
        syncTintOverlay();
        Blockbench?.setStatusBarText?.(
          `Tint Face Tool: cleared tintindex on "${facePick.cube.name || 'cube'}" (${res.changedFaces} faces)`
        );
        return;
      }

      const face = facePick.cube.faces?.[facePick.face];
      if (!face) return;
      const nextTint = isFaceTinted(face) ? TINT_CLEAR : TINT_SET;
      applyTintToFaceItems([{ cube: facePick.cube, faceKey: facePick.face, face }], nextTint, {
        useUndo: true,
        label: nextTint >= 0 ? 'Set face tintindex 0' : 'Clear face tintindex',
      });
      syncTintOverlay();
      Blockbench?.setStatusBarText?.(
        nextTint >= 0
          ? `Tint Face Tool: set tintindex 0 on ${facePick.cube.name || 'cube'}.${facePick.face}`
          : `Tint Face Tool: cleared tintindex on ${facePick.cube.name || 'cube'}.${facePick.face}`
      );
    } catch (err) {
      console.error('[Tint Face Tool] Click error:', err);
    }
  }

  function onTintToolKey(data) {
    if (!isTintToolActive() || data.input_in_focus) return;
    const event = data?.event;
    if (!event || (event.code !== 'Escape' && event.key !== 'Escape')) return;
    exitToDefaultTool();
    data.capture?.();
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  function onExternalChangeSyncOverlay() {
    if (!isTintToolActive()) return;
    syncTintOverlay();
  }

  function attachFaceActionsToUvToolbar() {
    const toolbar = getUvToolbar();
    if (!toolbar || !setFacesAction || !clearFacesAction) return false;
    for (const act of [setFacesAction, clearFacesAction]) {
      const already =
        Array.isArray(toolbar.children) &&
        toolbar.children.some((c) => c === act || c === act.id || c?.id === act.id);
      if (!already) {
        if (typeof toolbar.add === 'function') toolbar.add(act);
        else if (Array.isArray(toolbar.children)) {
          toolbar.children.push(act);
          toolbar.update?.();
        }
      }
    }
    attachedUvToolbar = toolbar;
    return true;
  }

  TriCube.applyTintToCubes = applyTintToCubes;
  TriCube.applyTintToFaceItems = applyTintToFaceItems;

  TriCube.registerTintToolsUi = function registerTintToolsUi() {
    if (typeof Action === 'function') {
      setCubesAction = new Action('set_tint_selected_cubes', {
        name: 'Set Tint (0) on Selected Cubes',
        description: 'Set "tintindex": 0 on all active faces of the selected cubes.',
        icon: 'format_color_fill',
        category: 'tools',
        click() {
          runCubeTintAction(TINT_SET);
        },
      });

      clearCubesAction = new Action('clear_tint_selected_cubes', {
        name: 'Clear Tint on Selected Cubes',
        description: 'Clear tintindex (-1) from all faces of the selected cubes.',
        icon: 'format_color_reset',
        category: 'tools',
        click() {
          runCubeTintAction(TINT_CLEAR);
        },
      });

      setFacesAction = new Action('set_tint_selected_faces', {
        name: 'Set Tint (0) on Selected Faces',
        description: 'Set "tintindex": 0 on only the currently selected cube faces.',
        icon: 'colorize',
        category: 'uv',
        click() {
          runFaceTintAction(TINT_SET);
        },
      });

      clearFacesAction = new Action('clear_tint_selected_faces', {
        name: 'Clear Tint on Selected Faces',
        description: 'Clear tintindex (-1) from only the currently selected cube faces.',
        icon: 'invert_colors_off',
        category: 'uv',
        click() {
          runFaceTintAction(TINT_CLEAR);
        },
      });

      if (typeof MenuBar !== 'undefined' && MenuBar?.menus?.tools) {
        MenuBar.menus.tools.addAction(setCubesAction);
        MenuBar.menus.tools.addAction(clearCubesAction);
        MenuBar.menus.tools.addAction(setFacesAction);
        MenuBar.menus.tools.addAction(clearFacesAction);
      }

      if (!attachFaceActionsToUvToolbar() && typeof setTimeout === 'function') {
        setTimeout(() => {
          try {
            attachFaceActionsToUvToolbar();
          } catch (_) {}
        }, 250);
      }
    }

    if (typeof Tool === 'function') {
      tintFaceTool = new Tool('tint_face_tool', {
        name: 'Tint Face Tool',
        description:
          'Highlights all tinted (tintindex >= 0) faces in green. Click a face to toggle tintindex 0, Shift+click to tint whole cube, Ctrl+click to clear whole cube.',
        icon: 'palette',
        category: 'tools',
        cursor: 'crosshair',
        selectElements: false,
        transformerMode: 'hidden',
        raycast_options: { vertices: false, edges: false },
        onSelect() {
          hoverFace = null;
          TriCube.clearPickGizmo?.();
          syncTintOverlay();
          Blockbench?.setStatusBarText?.(
            'Tint Face Tool: green outlines = tinted faces | click = toggle face | Shift = tint cube | Ctrl = clear cube'
          );
        },
        onUnselect() {
          hoverFace = null;
          TriCube.clearPickGizmo?.();
          TriCube.disposePickGizmo?.();
          Blockbench?.setStatusBarText?.('');
        },
        onCanvasMouseMove(ray) {
          onTintToolHover(ray);
        },
        onCanvasClick(ray) {
          onTintToolClick(ray);
        },
      });

      if (typeof MenuBar !== 'undefined' && MenuBar?.menus?.tools) {
        MenuBar.menus.tools.addAction(tintFaceTool);
      }
    }

    if (typeof Blockbench !== 'undefined' && typeof Blockbench.on === 'function') {
      Blockbench.on('press_key', onTintToolKey);
      Blockbench.on('undo', onExternalChangeSyncOverlay);
      Blockbench.on('redo', onExternalChangeSyncOverlay);
      Blockbench.on('finished_edit', onExternalChangeSyncOverlay);
    }
  };

  TriCube.unregisterTintToolsUi = function unregisterTintToolsUi() {
    if (typeof Blockbench !== 'undefined' && typeof Blockbench.removeListener === 'function') {
      try {
        Blockbench.removeListener('press_key', onTintToolKey);
      } catch (_) {}
      try {
        Blockbench.removeListener('undo', onExternalChangeSyncOverlay);
      } catch (_) {}
      try {
        Blockbench.removeListener('redo', onExternalChangeSyncOverlay);
      } catch (_) {}
      try {
        Blockbench.removeListener('finished_edit', onExternalChangeSyncOverlay);
      } catch (_) {}
    }

    if (attachedUvToolbar) {
      try {
        if (setFacesAction) attachedUvToolbar.remove?.(setFacesAction);
        if (clearFacesAction) attachedUvToolbar.remove?.(clearFacesAction);
      } catch (_) {}
      attachedUvToolbar = null;
    }

    for (const item of [setCubesAction, clearCubesAction, setFacesAction, clearFacesAction]) {
      try {
        item?.delete?.();
      } catch (_) {}
    }
    setCubesAction = null;
    clearCubesAction = null;
    setFacesAction = null;
    clearFacesAction = null;

    if (tintFaceTool) {
      try {
        if (isTintToolActive()) exitToDefaultTool();
      } catch (_) {}
      try {
        tintFaceTool.delete?.();
      } catch (_) {}
      tintFaceTool = null;
    }
  };
}
