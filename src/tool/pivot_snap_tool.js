/**
 * Pivot Snap Tool — click any snapped corner, edge, or face point to move
 * the selected cube(s) or group's pivot point without moving the geometry.
 */
function registerPivotSnapTool(TriCube) {
  const state = {
    hoverPick: null,
    snapMode: TriCube.SNAP.CORNER,
  };

  let tool = null;

  function isToolActive() {
    if (!tool) return false;
    const selected = (typeof Toolbox !== 'undefined' && Toolbox.selected) || Tool.selected;
    return selected === tool;
  }

  function status(text) {
    if (typeof Blockbench !== 'undefined' && Blockbench.setStatusBarText) {
      Blockbench.setStatusBarText(text);
      return;
    }
    console.log(`[Pivot Snap] ${text}`);
  }

  function formatCoord(v) {
    return v.map((n) => Number(n.toFixed(3))).join(', ');
  }

  function targetSummary(targets) {
    const count = targets.cubes.length || targets.groups.length;
    if (count === 0) return null;
    if (count === 1) return (targets.cubes[0] || targets.groups[0]).name || 'selection';
    return `${count} items`;
  }

  function clearHover() {
    state.hoverPick = null;
    TriCube.setHoverPickPoint?.(null);
  }

  function exitToDefaultTool() {
    const fallback = BarItems['translate'] || BarItems['move_tool'] || BarItems['resize'];
    if (fallback?.select) fallback.select();
  }

  function resolvePick(ray) {
    const event = ray?.event;
    state.snapMode = TriCube.snapModeFromEvent(event);
    return TriCube.pickWorldPointFromRaycastPivot(ray, state.snapMode);
  }

  function onCanvasHover(ray) {
    if (!ray) {
      clearHover();
      return;
    }

    const targets = TriCube.getPivotTargets();
    const label = targetSummary(targets);

    const pick = resolvePick(ray);
    if (!pick) {
      clearHover();
      if (!label) {
        status('Pivot Snap: click a cube to select it, then click any point to set its pivot');
      }
      return;
    }

    state.hoverPick = pick;
    TriCube.setHoverPickPoint?.(pick.point, pick.mode);

    const snapLabel =
      pick.mode === TriCube.SNAP.EDGE ? 'edge' : pick.mode === TriCube.SNAP.FACE ? 'face' : 'corner';

    if (!label) {
      status('Pivot Snap: no selection — click a cube to select it first');
      return;
    }

    status(
      `Pivot Snap (${label}): click to set pivot — ${snapLabel} snap (Shift = edge, Ctrl = face, Alt+click = select cube)`
    );
  }

  function selectRayCube(ray) {
    const cube = ray?.element instanceof Cube ? ray.element : ray?.cube;
    if (!(cube instanceof Cube)) return false;
    cube.select();
    if (typeof updateSelection === 'function') updateSelection();
    status(`Pivot Snap: selected "${cube.name || 'cube'}" — click any corner, edge, or face to set pivot`);
    return true;
  }

  function onCanvasClick(ray) {
    try {
      if (!ray && !state.hoverPick) {
        status('Pivot Snap: click a cube corner, edge, or face');
        return;
      }

      if (ray?.event?.altKey) {
        if (!selectRayCube(ray)) {
          status('Pivot Snap: Alt+click a cube to select it');
        }
        return;
      }

      const targets = TriCube.getPivotTargets();
      if (!targets.groups.length && !targets.cubes.length) {
        if (!selectRayCube(ray)) {
          status('Pivot Snap: select a cube or group first');
        }
        return;
      }

      const pick = (ray ? resolvePick(ray) : null) || state.hoverPick;
      if (!pick) {
        status('Pivot Snap: could not resolve a snap point');
        return;
      }

      const result = TriCube.setTargetsPivotToDisplayPoint(pick.point, targets);
      if (!result.applied) {
        status('Pivot Snap: select a cube or group first');
        return;
      }

      state.hoverPick = pick;
      TriCube.setHoverPickPoint?.(pick.point, pick.mode);

      const snapLabel =
        pick.mode === TriCube.SNAP.EDGE ? 'edge' : pick.mode === TriCube.SNAP.FACE ? 'face' : 'corner';
      const coords = result.origin ? ` [${formatCoord(result.origin)}]` : '';
      status(`Pivot Snap: set pivot of ${result.label} to${coords} (${snapLabel})`);
    } catch (err) {
      console.error('[Pivot Snap] Failed to set pivot:', err);
      status(`Pivot Snap error: ${err?.message || err}`);
    }
  }

  function onPressKey(data) {
    if (!isToolActive()) return;

    const event = data?.event;
    if (!event || (event.code !== 'Escape' && event.key !== 'Escape')) return;
    if (data.input_in_focus) return;

    exitToDefaultTool();

    data.capture?.();
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  TriCube._pivotToolState = state;

  TriCube.registerPivotSnapToolUi = function registerPivotSnapToolUi() {
    tool = new Tool('pivot_snap_tool', {
      name: 'Pivot Snap Tool',
      description:
        'Quickly move the selected cube or group pivot to any picked corner, edge, or face without moving geometry. Default = corner, Shift = edge, Ctrl = face, Alt+click = select cube.',
      icon: 'gps_fixed',
      category: 'tools',
      cursor: 'crosshair',
      selectElements: false,
      transformerMode: 'hidden',
      raycast_options: { vertices: true, edges: true },
      onSelect() {
        state.hoverPick = null;
        TriCube.clearPickGizmo?.();
        const targets = TriCube.getPivotTargets();
        const label = targetSummary(targets);
        if (label) {
          status(
            `Pivot Snap (${label}): click any corner, edge, or face to set pivot — Shift = edge, Ctrl = face`
          );
        } else {
          status('Pivot Snap: click a cube to select it, then click any point to set its pivot');
        }
      },
      onUnselect() {
        state.hoverPick = null;
        TriCube.clearPickGizmo?.();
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

  TriCube.unregisterPivotSnapToolUi = function unregisterPivotSnapToolUi() {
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
