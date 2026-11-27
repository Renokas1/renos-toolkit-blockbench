/**
 * Edge Bridge Tool — 2 clicks (Edge A -> Edge B) to bridge two cube edges
 * with 1 flat panel or 2..9 smoothly curved loft cubes (great for bumper corners,
 * wheel arches, and boat hulls).
 */
function registerEdgeBridgeTool(TriCube) {
  const DEPTH_PRESETS = [0.25, 0.5, 1, 2];

  const state = {
    edgeA: null,
    hoverEdge: null,
    segments: 1,
    curveMode: 'smooth', // 'smooth' | 'linear'
    flipTwist: false,
    depthIndex: 2, // default 1
  };

  let tool = null;

  function isToolActive() {
    if (!tool) return false;
    const selected = (typeof Toolbox !== 'undefined' && Toolbox.selected) || Tool.selected;
    return selected === tool;
  }

  function currentDepth() {
    return DEPTH_PRESETS[state.depthIndex] ?? 1;
  }

  function status(text) {
    if (typeof Blockbench !== 'undefined' && Blockbench.setStatusBarText) {
      Blockbench.setStatusBarText(text);
      return;
    }
    console.log(`[Edge Bridge] ${text}`);
  }

  function updateToolLabel() {
    if (!tool) return;
    const step = state.edgeA ? '1/2' : `${state.segments}seg`;
    tool.setName(`Edge Bridge Tool (${step})`);
  }

  function settingsHint() {
    const curve = state.segments > 1 ? ` | ${state.curveMode} [C]` : '';
    const flip = state.flipTwist ? ' | flipped' : '';
    return `Segs: ${state.segments} [1-9, +/-]${curve} | Depth: ${currentDepth()} [[/]]${flip} [F flip]`;
  }

  function bridgeOptions() {
    return {
      segments: state.segments,
      curveMode: state.curveMode,
      flipTwist: state.flipTwist,
      depth: currentDepth(),
      biasCenter: TriCube.getProjectCenterDisplay?.(),
    };
  }

  function syncPreview() {
    const highlights = [];
    if (state.edgeA) {
      highlights.push({ type: 'edge', a: state.edgeA.a, b: state.edgeA.b, color: 0x33ff66 });
    }
    if (state.hoverEdge) {
      highlights.push({
        type: 'edge',
        a: state.hoverEdge.a,
        b: state.hoverEdge.b,
        color: state.edgeA ? 0xffcc33 : 0x44aaff,
      });
    }
    TriCube.setHighlightsPreview?.(highlights);

    if (state.edgeA && state.hoverEdge) {
      const result = TriCube.computeEdgeBridge(state.edgeA, state.hoverEdge, bridgeOptions());
      if (result.valid) {
        TriCube.setGhostCubesPreview?.(result.cubes.map((c) => c.corners));
        return result;
      }
    }
    TriCube.setGhostCubesPreview?.(null);
    return null;
  }

  function resetPicks() {
    state.edgeA = null;
    state.hoverEdge = null;
    state.flipTwist = false;
    TriCube.clearPickGizmo?.();
    updateToolLabel();
  }

  function exitToDefaultTool() {
    const fallback = BarItems['translate'] || BarItems['move_tool'] || BarItems['resize'];
    if (fallback?.select) fallback.select();
  }

  function onCanvasHover(ray) {
    if (!ray) {
      state.hoverEdge = null;
      syncPreview();
      return;
    }

    const edge = TriCube.pickEdgeFromRaycast(ray);
    state.hoverEdge = edge;
    const preview = syncPreview();

    if (!edge) {
      status(
        state.edgeA
          ? `Edge Bridge (1/2): hover second edge — ${settingsHint()}`
          : `Edge Bridge: hover first cube edge — ${settingsHint()}`
      );
      return;
    }

    if (state.edgeA) {
      if (preview && !preview.valid) {
        status(`Edge Bridge: ${preview.error}`);
      } else {
        status(`Edge Bridge (1/2): click to create bridge — ${settingsHint()}`);
      }
    } else {
      status(`Edge Bridge: click to lock first edge — ${settingsHint()}`);
    }
  }

  function finishBridge(edgeA, edgeB) {
    const computed = TriCube.computeEdgeBridge(edgeA, edgeB, bridgeOptions());
    if (!computed.valid) {
      status(`Edge Bridge: ${computed.error}`);
      if (typeof Blockbench !== 'undefined' && Blockbench.showQuickMessage) {
        Blockbench.showQuickMessage(`Edge Bridge: ${computed.error}`, 2500);
      }
      return;
    }

    const sourcePicks = [
      { point: edgeA.a, cube: edgeA.cube },
      { point: edgeA.b, cube: edgeA.cube },
      { point: edgeB.a, cube: edgeB.cube },
    ];
    const parent = TriCube.getInsertionParent(sourcePicks);

    Undo.initEdit({ elements: [], outliner: true, selection: true });

    const created = [];
    for (let i = 0; i < computed.cubes.length; i++) {
      const cube = TriCube.createCubeFromResult(computed.cubes[i], parent, sourcePicks, {
        cubeName: computed.cubes.length > 1 ? `bridge_${i + 1}` : 'bridge',
        skipSelect: true,
      });
      created.push(cube);
    }

    if (created.length) {
      if (typeof unselectAll === 'function') unselectAll();
      created.forEach((c) => {
        if (typeof c.selectLow === 'function') c.selectLow(true);
        else c.select();
      });
      if (typeof updateSelection === 'function') updateSelection();
    }

    Canvas.updateView({
      elements: created,
      element_aspects: { geometry: true, transform: true, faces: true },
      selection: true,
    });

    Undo.finishEdit(
      created.length > 1 ? `Edge bridge (${created.length} segments)` : 'Edge bridge'
    );
    status(`Edge Bridge: created ${created.length} cube${created.length > 1 ? 's' : ''}`);
    resetPicks();
  }

  function onCanvasClick(ray) {
    try {
      const edge = (ray ? TriCube.pickEdgeFromRaycast(ray) : null) || state.hoverEdge;
      if (!edge) {
        status('Edge Bridge: click near a cube edge');
        return;
      }

      if (!state.edgeA) {
        state.edgeA = edge;
        state.hoverEdge = null;
        updateToolLabel();
        syncPreview();
        status(`Edge Bridge (1/2): locked first edge — pick second edge (${settingsHint()})`);
        return;
      }

      finishBridge(state.edgeA, edge);
    } catch (err) {
      console.error('[Edge Bridge] Click error:', err);
      status(`Edge Bridge error: ${err?.message || err}`);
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
      if (state.edgeA) {
        resetPicks();
        status('Edge Bridge: first edge cleared');
      } else {
        exitToDefaultTool();
      }
      handled = true;
    } else if (/^[1-9]$/.test(key)) {
      state.segments = Number(key);
      handled = true;
    } else if (key === '+' || key === '=' || code === 'NumpadAdd') {
      state.segments = Math.min(12, state.segments + 1);
      handled = true;
    } else if (key === '-' || key === '_' || code === 'NumpadSubtract') {
      state.segments = Math.max(1, state.segments - 1);
      handled = true;
    } else if (key === 'c' || key === 'C') {
      state.curveMode = state.curveMode === 'smooth' ? 'linear' : 'smooth';
      handled = true;
    } else if (key === 'f' || key === 'F') {
      state.flipTwist = !state.flipTwist;
      handled = true;
    } else if (key === '[') {
      state.depthIndex = Math.max(0, state.depthIndex - 1);
      handled = true;
    } else if (key === ']') {
      state.depthIndex = Math.min(DEPTH_PRESETS.length - 1, state.depthIndex + 1);
      handled = true;
    }

    if (!handled) return;

    updateToolLabel();
    syncPreview();
    if (code !== 'Escape' && key !== 'Escape') {
      status(`Edge Bridge: ${settingsHint()}`);
    }

    data.capture?.();
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  TriCube._edgeBridgeState = state;

  TriCube.registerEdgeBridgeToolUi = function registerEdgeBridgeToolUi() {
    tool = new Tool('edge_bridge_tool', {
      name: 'Edge Bridge Tool',
      description:
        'Bridge two cube edges with 1 flat panel or 2-12 smoothly curved loft cubes. Keys: 1-9 or +/- = segments, C = smooth/linear, F = flip twist, [/] = depth.',
      icon: 'linear_scale',
      category: 'tools',
      cursor: 'crosshair',
      selectElements: false,
      transformerMode: 'hidden',
      raycast_options: { vertices: true, edges: true },
      onSelect() {
        resetPicks();
        status(`Edge Bridge: click first cube edge — ${settingsHint()}`);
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

  TriCube.unregisterEdgeBridgeToolUi = function unregisterEdgeBridgeToolUi() {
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
