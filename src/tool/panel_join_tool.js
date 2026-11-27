/**
 * Panel Join Tool — click two angled cube faces to:
 *  - Miter mode: extend/trim both cubes so their outer faces meet flush at their seam.
 *  - Bevel mode: trim both cubes back and insert 1..6 chamfer/curved corner panels.
 */
function registerPanelJoinTool(TriCube) {
  const BEVEL_SIZES = [0.5, 1, 1.5, 2, 3, 4, 6];

  const state = {
    faceA: null,
    hoverFace: null,
    mode: 'miter', // 'miter' | 'bevel'
    bevelSizeIndex: 3, // default 2
    bevelSegments: 1,
    curveMode: 'smooth',
  };

  let tool = null;

  function isToolActive() {
    if (!tool) return false;
    const selected = (typeof Toolbox !== 'undefined' && Toolbox.selected) || Tool.selected;
    return selected === tool;
  }

  function currentBevelSize() {
    return BEVEL_SIZES[state.bevelSizeIndex] ?? 2;
  }

  function status(text) {
    if (typeof Blockbench !== 'undefined' && Blockbench.setStatusBarText) {
      Blockbench.setStatusBarText(text);
      return;
    }
    console.log(`[Panel Join] ${text}`);
  }

  function updateToolLabel() {
    if (!tool) return;
    const modeTag = state.mode === 'bevel' ? `Bevel ${state.bevelSegments}` : 'Miter';
    tool.setName(`Panel Join Tool (${modeTag})`);
  }

  function settingsHint() {
    if (state.mode === 'miter') {
      return 'Mode: Miter [M = Bevel]';
    }
    const curve = state.bevelSegments > 1 ? ` | ${state.curveMode} [C]` : '';
    return `Mode: Bevel [M = Miter] | Size: ${currentBevelSize()} [+/-] | Segs: ${state.bevelSegments} [1-6]${curve}`;
  }

  function joinOptions() {
    return {
      mode: state.mode,
      bevelSize: currentBevelSize(),
      bevelSegments: state.bevelSegments,
      curveMode: state.curveMode,
      biasCenter: TriCube.getProjectCenterDisplay?.(),
    };
  }

  function syncPreview() {
    const highlights = [];
    if (state.faceA) {
      highlights.push({ type: 'face', corners: state.faceA.corners, color: 0x33ff66 });
    }
    if (state.hoverFace && state.hoverFace.cube !== state.faceA?.cube) {
      highlights.push({
        type: 'face',
        corners: state.hoverFace.corners,
        color: state.faceA ? 0xffcc33 : 0x44aaff,
      });
    }
    TriCube.setHighlightsPreview?.(highlights);

    if (state.faceA && state.hoverFace && state.hoverFace.cube !== state.faceA.cube) {
      const result = TriCube.computePanelJoin(state.faceA, state.hoverFace, joinOptions());
      if (result.valid) {
        const ghosts = [
          { corners: result.panelA.ghostCorners, color: 0x44ddff },
          { corners: result.panelB.ghostCorners, color: 0x44ddff },
        ];
        for (const c of result.bevelCubes) {
          ghosts.push({ corners: c.corners, color: 0x66ff99 });
        }
        TriCube.setGhostCubesPreview?.(ghosts);
        return result;
      }
      TriCube.setGhostCubesPreview?.(null);
      return result;
    }

    TriCube.setGhostCubesPreview?.(null);
    return null;
  }

  function resetPicks() {
    state.faceA = null;
    state.hoverFace = null;
    TriCube.clearPickGizmo?.();
    updateToolLabel();
  }

  function exitToDefaultTool() {
    const fallback = BarItems['translate'] || BarItems['move_tool'] || BarItems['resize'];
    if (fallback?.select) fallback.select();
  }

  function onCanvasHover(ray) {
    if (!ray) {
      state.hoverFace = null;
      syncPreview();
      return;
    }

    const face = TriCube.pickFaceFromRaycast(ray);
    state.hoverFace = face;
    const preview = syncPreview();

    if (!face) {
      status(
        state.faceA
          ? `Panel Join (1/2): hover second angled face — ${settingsHint()}`
          : `Panel Join: click first panel face — ${settingsHint()}`
      );
      return;
    }

    if (state.faceA) {
      if (face.cube === state.faceA.cube) {
        status(`Panel Join (1/2): hover a face on a DIFFERENT cube — ${settingsHint()}`);
      } else if (preview && !preview.valid) {
        status(`Panel Join: ${preview.error}`);
      } else {
        const action = state.mode === 'bevel' ? 'trim & bevel' : 'join flush';
        status(`Panel Join (1/2): click to ${action} — ${settingsHint()}`);
      }
    } else {
      status(`Panel Join: click to lock first face — ${settingsHint()}`);
    }
  }

  function finishJoin(faceA, faceB) {
    const computed = TriCube.computePanelJoin(faceA, faceB, joinOptions());
    if (!computed.valid) {
      status(`Panel Join: ${computed.error}`);
      if (typeof Blockbench !== 'undefined' && Blockbench.showQuickMessage) {
        Blockbench.showQuickMessage(`Panel Join: ${computed.error}`, 2500);
      }
      return;
    }

    const cubeA = faceA.cube;
    const cubeB = faceB.cube;
    const isBevel = computed.mode === 'bevel' && computed.bevelCubes.length > 0;

    Undo.initEdit({
      elements: [cubeA, cubeB],
      outliner: isBevel,
      selection: true,
    });

    cubeA.from.splice(0, 3, ...computed.panelA.newFrom);
    cubeA.to.splice(0, 3, ...computed.panelA.newTo);
    cubeA.preview_controller?.updateTransform?.(cubeA);
    cubeA.preview_controller?.updateGeometry?.(cubeA);

    cubeB.from.splice(0, 3, ...computed.panelB.newFrom);
    cubeB.to.splice(0, 3, ...computed.panelB.newTo);
    cubeB.preview_controller?.updateTransform?.(cubeB);
    cubeB.preview_controller?.updateGeometry?.(cubeB);

    const created = [];
    if (isBevel) {
      const sourcePicks = [
        { point: computed.panelA.edge.a, cube: cubeA },
        { point: computed.panelA.edge.b, cube: cubeA },
        { point: computed.panelB.edge.a, cube: cubeB },
      ];
      const parent = TriCube.getInsertionParent(sourcePicks);
      for (let i = 0; i < computed.bevelCubes.length; i++) {
        const bevelCube = TriCube.createCubeFromResult(computed.bevelCubes[i], parent, sourcePicks, {
          cubeName: computed.bevelCubes.length > 1 ? `bevel_${i + 1}` : 'bevel',
          skipSelect: true,
        });
        created.push(bevelCube);
      }
    }

    const updated = [cubeA, cubeB, ...created];
    Canvas.updateView({
      elements: updated,
      element_aspects: { geometry: true, transform: true, faces: true },
      selection: true,
    });

    Undo.finishEdit(isBevel ? `Bevel panels (${created.length} segments)` : 'Miter join panels');

    if (created.length) {
      status(`Panel Join: trimmed panels & added ${created.length} bevel cube${created.length > 1 ? 's' : ''}`);
    } else {
      status('Panel Join: joined panels cleanly at intersection seam');
    }
    resetPicks();
  }

  function onCanvasClick(ray) {
    try {
      const face = (ray ? TriCube.pickFaceFromRaycast(ray) : null) || state.hoverFace;
      if (!face) {
        status('Panel Join: click a cube face');
        return;
      }

      if (!state.faceA) {
        state.faceA = face;
        state.hoverFace = null;
        updateToolLabel();
        syncPreview();
        status(`Panel Join (1/2): locked face on "${face.cube.name || 'cube'}" — click second face (${settingsHint()})`);
        return;
      }

      if (face.cube === state.faceA.cube) {
        status('Panel Join: pick a face on a different cube');
        return;
      }

      finishJoin(state.faceA, face);
    } catch (err) {
      console.error('[Panel Join] Click error:', err);
      status(`Panel Join error: ${err?.message || err}`);
    }
  }

  function onPressKey(data) {
    if (!isToolActive()) return;
    if (data.input_in_focus) return;

    const event = data?.event;
    if (!event || event.ctrlKey || event.altKey || event.metaKey) return;

    const key = event.key;
    const code = event.code;
    let handled = false;

    if (code === 'Escape' || key === 'Escape') {
      if (state.faceA) {
        resetPicks();
        status('Panel Join: first face cleared');
      } else {
        exitToDefaultTool();
      }
      handled = true;
    } else if (key === 'm' || key === 'M' || key === 'b' || key === 'B') {
      state.mode = state.mode === 'miter' ? 'bevel' : 'miter';
      handled = true;
    } else if (/^[1-6]$/.test(key)) {
      state.mode = 'bevel';
      state.bevelSegments = Number(key);
      handled = true;
    } else if (key === '+' || key === '=' || key === ']' || code === 'NumpadAdd') {
      state.mode = 'bevel';
      state.bevelSizeIndex = Math.min(BEVEL_SIZES.length - 1, state.bevelSizeIndex + 1);
      handled = true;
    } else if (key === '-' || key === '_' || key === '[' || code === 'NumpadSubtract') {
      state.mode = 'bevel';
      state.bevelSizeIndex = Math.max(0, state.bevelSizeIndex - 1);
      handled = true;
    } else if (key === 'c' || key === 'C') {
      state.curveMode = state.curveMode === 'smooth' ? 'linear' : 'smooth';
      handled = true;
    }

    if (!handled) return;

    updateToolLabel();
    syncPreview();
    if (code !== 'Escape' && key !== 'Escape') {
      status(`Panel Join: ${settingsHint()}`);
    }

    data.capture?.();
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  TriCube._panelJoinState = state;

  TriCube.registerPanelJoinToolUi = function registerPanelJoinToolUi() {
    tool = new Tool('panel_join_tool', {
      name: 'Panel Join Tool',
      description:
        'Click two angled cube faces to extend/trim them flush at their seam (Miter) or add chamfer/curved bevel panels (Bevel). Keys: M = Miter/Bevel, 1-6 = bevel segments, +/- = bevel size, C = smooth/linear.',
      icon: 'rounded_corner',
      category: 'tools',
      cursor: 'crosshair',
      selectElements: false,
      transformerMode: 'hidden',
      raycast_options: { vertices: true, edges: true },
      onSelect() {
        resetPicks();
        status(`Panel Join: click first panel face — ${settingsHint()}`);
      },
      onUnselect() {
        resetPicks();
        TriCube.disposePickGizmo?.();
        status('');
      },
      onCanvasMouseMove(ray) {
        onCanvasHover(ray);
      },
      onCanvasClick(ray) {
        onCanvasClick(ray);
      },
    });
    MenuBar.menus.tools.addAction(tool);

    Blockbench.on('press_key', onPressKey);

    return tool;
  };

  TriCube.unregisterPanelJoinToolUi = function unregisterPanelJoinToolUi() {
    try {
      Blockbench.removeListener('press_key', onPressKey);
    } catch (_) {}
    if (tool) {
      try {
        if (isToolActive()) exitToDefaultTool();
      } catch (_) {}
      try {
        tool.delete();
      } catch (_) {}
      tool = null;
    }
  };
}
