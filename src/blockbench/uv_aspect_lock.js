/**
 * Lock UV Aspect Ratio toggle in the UV toolbar.
 *
 * Works regardless of how UV size is edited (UV Size X/Y sliders, typed values,
 * arrow buttons, or dragging UV edges on the 2D UV canvas) by intercepting cube
 * UV updates directly while ignoring UV moves, 3D cube resizes, and Undo/Redo.
 */
function registerUvAspectLock(TriCube) {
  let toggle = null;
  let attachedToolbar = null;
  let locked = false;
  let isApplying = false;
  let inUndoDepth = 0;

  // Per-face last observed UV [u1, v1, u2, v2]
  const lastKnownUv = new Map();
  // Per-cube last observed 3D bounds [fx, fy, fz, tx, ty, tz] to ignore 3D Auto-UV resizes
  const lastKnownBounds = new Map();
  // Per-face anchor UV captured at edit start so continuous drags keep exact starting ratio
  const editAnchors = new Map();

  let origPreviewUpdateUV = null;
  let origCanvasUpdateUV = null;
  let origCanvasUpdateView = null;
  let origUndo = null;
  let origRedo = null;

  function faceKeys() {
    return TriCube.FACE_KEYS || ['north', 'south', 'east', 'west', 'up', 'down'];
  }

  function getUvToolbar() {
    if (typeof Toolbars !== 'undefined' && Toolbars) {
      if (Toolbars.main_uv) return Toolbars.main_uv;
      if (Toolbars.uv_editor) return Toolbars.uv_editor;
      for (const key of Object.keys(Toolbars)) {
        if (key.includes('uv') && Toolbars[key]) return Toolbars[key];
      }
    }
    if (typeof UVEditor !== 'undefined' && UVEditor?.bar) {
      return UVEditor.bar;
    }
    return null;
  }

  function getCubeBounds(cube) {
    if (!cube?.from || !cube?.to) return null;
    return [cube.from[0], cube.from[1], cube.from[2], cube.to[0], cube.to[1], cube.to[2]];
  }

  function boundsChanged(prev, next) {
    if (!prev || !next) return false;
    for (let i = 0; i < 6; i++) {
      if (Math.abs(prev[i] - next[i]) > 1e-5) return true;
    }
    return false;
  }

  function snapshotCube(cube, alsoAnchor = false) {
    if (!cube?.faces) return;
    const bounds = getCubeBounds(cube);
    if (bounds) lastKnownBounds.set(cube, bounds);
    for (const key of faceKeys()) {
      const face = cube.faces[key];
      if (face?.uv && face.uv.length >= 4) {
        const copy = face.uv.slice(0, 4);
        lastKnownUv.set(face, copy);
        if (alsoAnchor) editAnchors.set(face, copy.slice());
      }
    }
  }

  function refreshAllSnapshots(alsoAnchor = false) {
    if (alsoAnchor) editAnchors.clear();
    const list =
      typeof Cube !== 'undefined' && Array.isArray(Cube.selected) && Cube.selected.length
        ? Cube.selected
        : typeof Cube !== 'undefined' && Array.isArray(Cube.all)
          ? Cube.all
          : [];
    for (const cube of list) {
      snapshotCube(cube, alsoAnchor);
    }
  }

  function refreshUvPanelUi() {
    try {
      if (typeof UVEditor !== 'undefined' && UVEditor) {
        if (typeof UVEditor.displayUV === 'function') UVEditor.displayUV();
        if (typeof UVEditor.loadData === 'function') UVEditor.loadData();
        if (UVEditor.vue && typeof UVEditor.vue.$forceUpdate === 'function') {
          UVEditor.vue.$forceUpdate();
        }
      }
    } catch (_) {}

    try {
      const toolbar = attachedToolbar || getUvToolbar();
      if (Array.isArray(toolbar?.children)) {
        for (const item of toolbar.children) {
          const widget =
            typeof item === 'string' && typeof BarItems !== 'undefined' ? BarItems[item] : item;
          if (widget && typeof widget.update === 'function' && widget !== toggle) {
            widget.update();
          }
        }
      }
    } catch (_) {}

    if (typeof TickUpdates !== 'undefined') {
      TickUpdates.main_uv = true;
    }
  }

  /**
   * Inspect a cube's faces: if a single UV axis (width OR height) changed while 3D bounds
   * stayed fixed, scale the partner UV axis proportionally from the anchor UV.
   */
  function enforceAspectOnCube(cube) {
    if (!cube?.faces) return false;

    const currentBounds = getCubeBounds(cube);
    const prevBounds = lastKnownBounds.get(cube);

    // If lock is off, in undo/redo, or cube 3D bounds changed (e.g. Auto-UV on 3D resize),
    // simply record the new state without modifying UV.
    if (!locked || isApplying || inUndoDepth > 0 || boundsChanged(prevBounds, currentBounds)) {
      snapshotCube(cube, false);
      return false;
    }

    let adjusted = false;
    const eps = 1e-5;

    for (const key of faceKeys()) {
      const face = cube.faces[key];
      if (!face?.uv || face.uv.length < 4) continue;

      const prevUv = lastKnownUv.get(face);
      if (!prevUv) {
        lastKnownUv.set(face, face.uv.slice(0, 4));
        continue;
      }

      const prevW = prevUv[2] - prevUv[0];
      const prevH = prevUv[3] - prevUv[1];
      const newW = face.uv[2] - face.uv[0];
      const newH = face.uv[3] - face.uv[1];

      const wChanged = Math.abs(newW - prevW) > eps;
      const hChanged = Math.abs(newH - prevH) > eps;

      if (wChanged !== hChanged) {
        const changedAxis = wChanged ? 'x' : 'y';
        const anchorUv = editAnchors.get(face) || prevUv;
        const nextUv = TriCube.applyProportionalUvResize(face.uv, anchorUv, changedAxis);
        if (nextUv) {
          face.uv[0] = nextUv[0];
          face.uv[1] = nextUv[1];
          face.uv[2] = nextUv[2];
          face.uv[3] = nextUv[3];
          adjusted = true;
        }
      }

      lastKnownUv.set(face, face.uv.slice(0, 4));
    }

    if (currentBounds) lastKnownBounds.set(cube, currentBounds);
    return adjusted;
  }

  function installHooks() {
    if (
      !origPreviewUpdateUV &&
      typeof Cube !== 'undefined' &&
      Cube?.preview_controller &&
      typeof Cube.preview_controller.updateUV === 'function'
    ) {
      origPreviewUpdateUV = Cube.preview_controller.updateUV;
      Cube.preview_controller.updateUV = function wrappedPreviewUpdateUV(cube, ...args) {
        let adjusted = false;
        if (cube) {
          adjusted = enforceAspectOnCube(cube);
        }
        const res = origPreviewUpdateUV.call(this, cube, ...args);
        if (adjusted) {
          isApplying = true;
          try {
            refreshUvPanelUi();
          } finally {
            isApplying = false;
          }
        }
        return res;
      };
    }

    if (!origCanvasUpdateUV && typeof Canvas !== 'undefined' && typeof Canvas.updateUV === 'function') {
      origCanvasUpdateUV = Canvas.updateUV;
      Canvas.updateUV = function wrappedCanvasUpdateUV(cube, ...args) {
        let adjusted = false;
        if (cube) {
          adjusted = enforceAspectOnCube(cube);
        }
        const res = origCanvasUpdateUV.call(this, cube, ...args);
        if (adjusted) {
          isApplying = true;
          try {
            refreshUvPanelUi();
          } finally {
            isApplying = false;
          }
        }
        return res;
      };
    }

    if (
      !origCanvasUpdateView &&
      typeof Canvas !== 'undefined' &&
      typeof Canvas.updateView === 'function'
    ) {
      origCanvasUpdateView = Canvas.updateView;
      Canvas.updateView = function wrappedCanvasUpdateView(options, ...args) {
        let adjusted = false;
        if (locked && !isApplying && inUndoDepth === 0 && options?.element_aspects?.uv) {
          const list = Array.isArray(options.elements)
            ? options.elements
            : typeof Cube !== 'undefined' && Array.isArray(Cube.selected)
              ? Cube.selected
              : [];
          for (const el of list) {
            if (el?.faces && enforceAspectOnCube(el)) {
              adjusted = true;
            }
          }
        }
        const res = origCanvasUpdateView.call(this, options, ...args);
        if (adjusted) {
          isApplying = true;
          try {
            refreshUvPanelUi();
          } finally {
            isApplying = false;
          }
        }
        return res;
      };
    }

    if (!origUndo && typeof Undo !== 'undefined' && typeof Undo.undo === 'function') {
      origUndo = Undo.undo;
      Undo.undo = function wrappedUndo(...args) {
        inUndoDepth++;
        try {
          return origUndo.apply(this, args);
        } finally {
          inUndoDepth--;
          editAnchors.clear();
          refreshAllSnapshots(false);
        }
      };
    }

    if (!origRedo && typeof Undo !== 'undefined' && typeof Undo.redo === 'function') {
      origRedo = Undo.redo;
      Undo.redo = function wrappedRedo(...args) {
        inUndoDepth++;
        try {
          return origRedo.apply(this, args);
        } finally {
          inUndoDepth--;
          editAnchors.clear();
          refreshAllSnapshots(false);
        }
      };
    }
  }

  function uninstallHooks() {
    if (origPreviewUpdateUV && typeof Cube !== 'undefined' && Cube?.preview_controller) {
      Cube.preview_controller.updateUV = origPreviewUpdateUV;
      origPreviewUpdateUV = null;
    }
    if (origCanvasUpdateUV && typeof Canvas !== 'undefined') {
      Canvas.updateUV = origCanvasUpdateUV;
      origCanvasUpdateUV = null;
    }
    if (origCanvasUpdateView && typeof Canvas !== 'undefined') {
      Canvas.updateView = origCanvasUpdateView;
      origCanvasUpdateView = null;
    }
    if (origUndo && typeof Undo !== 'undefined') {
      Undo.undo = origUndo;
      origUndo = null;
    }
    if (origRedo && typeof Undo !== 'undefined') {
      Undo.redo = origRedo;
      origRedo = null;
    }
  }

  function onInitEdit() {
    if (inUndoDepth > 0) return;
    refreshAllSnapshots(true);
  }

  function onFinishEdit() {
    if (!locked || inUndoDepth > 0) return;
    const list = typeof Cube !== 'undefined' && Array.isArray(Cube.selected) ? Cube.selected : [];
    const adjustedCubes = [];
    for (const cube of list) {
      if (enforceAspectOnCube(cube)) {
        adjustedCubes.push(cube);
      }
    }
    if (adjustedCubes.length) {
      isApplying = true;
      try {
        for (const cube of adjustedCubes) {
          origPreviewUpdateUV?.call(Cube.preview_controller, cube);
        }
        refreshUvPanelUi();
      } finally {
        isApplying = false;
      }
    }
  }

  function onFinishedEdit() {
    editAnchors.clear();
    refreshAllSnapshots(false);
  }

  function onSelectionChange() {
    editAnchors.clear();
    refreshAllSnapshots(false);
  }

  function attachToToolbar() {
    const toolbar = getUvToolbar();
    if (!toolbar || !toggle) return false;

    const alreadyInToolbar =
      Array.isArray(toolbar.children) &&
      toolbar.children.some((c) => c === toggle || c === toggle.id || c?.id === toggle.id);

    if (!alreadyInToolbar) {
      if (typeof toolbar.add === 'function') {
        toolbar.add(toggle);
      } else if (Array.isArray(toolbar.children)) {
        toolbar.children.push(toggle);
        toolbar.update?.();
      }
    }
    attachedToolbar = toolbar;
    return true;
  }

  TriCube.registerUvAspectLockUi = function registerUvAspectLockUi() {
    if (typeof Toggle !== 'function') return null;

    installHooks();
    refreshAllSnapshots(false);

    toggle = new Toggle('uv_lock_aspect_ratio', {
      name: 'Lock UV Aspect Ratio',
      description:
        'Keep UV width/height aspect ratio locked whenever you resize UV Size X or Y.',
      icon: 'lock_open',
      category: 'uv',
      default: false,
      onChange(value) {
        locked = !!value;
        toggle?.setIcon?.(locked ? 'lock' : 'lock_open');
        editAnchors.clear();
        refreshAllSnapshots(false);
        if (typeof Blockbench !== 'undefined' && Blockbench.setStatusBarText) {
          Blockbench.setStatusBarText(
            locked ? 'UV Aspect Ratio: locked' : 'UV Aspect Ratio: unlocked'
          );
        }
      },
    });

    if (!attachToToolbar() && typeof setTimeout === 'function') {
      setTimeout(() => {
        try {
          installHooks();
          attachToToolbar();
        } catch (err) {
          console.warn('[Reno Toolkit] Delayed UV toolbar attach failed:', err);
        }
      }, 250);
    }

    if (typeof Blockbench !== 'undefined' && typeof Blockbench.on === 'function') {
      Blockbench.on('init_edit', onInitEdit);
      Blockbench.on('finish_edit', onFinishEdit);
      Blockbench.on('finished_edit', onFinishedEdit);
      Blockbench.on('update_selection', onSelectionChange);
    }

    return toggle;
  };

  TriCube.unregisterUvAspectLockUi = function unregisterUvAspectLockUi() {
    locked = false;
    uninstallHooks();
    lastKnownUv.clear();
    lastKnownBounds.clear();
    editAnchors.clear();

    if (typeof Blockbench !== 'undefined' && typeof Blockbench.removeListener === 'function') {
      try {
        Blockbench.removeListener('init_edit', onInitEdit);
      } catch (_) {}
      try {
        Blockbench.removeListener('finish_edit', onFinishEdit);
      } catch (_) {}
      try {
        Blockbench.removeListener('finished_edit', onFinishedEdit);
      } catch (_) {}
      try {
        Blockbench.removeListener('update_selection', onSelectionChange);
      } catch (_) {}
    }

    if (attachedToolbar && toggle) {
      try {
        attachedToolbar.remove?.(toggle);
      } catch (_) {}
      attachedToolbar = null;
    }

    if (toggle) {
      try {
        toggle.delete?.();
      } catch (_) {}
      toggle = null;
    }
  };

  TriCube._uvAspectLock = {
    isLocked: () => locked,
    setLocked: (val) => {
      locked = !!val;
      if (toggle?.set) toggle.set(locked);
    },
    enforceOnCube: enforceAspectOnCube,
  };
}
