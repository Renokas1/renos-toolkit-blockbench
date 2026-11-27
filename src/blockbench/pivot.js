/**
 * Blockbench pivot helpers — resolve selected targets and transfer their pivot
 * to a picked display-space point without moving geometry visually.
 */
function getDirectlySelectedGroups() {
  if (typeof Group === 'undefined') return [];
  if (Array.isArray(Group.multi_selected) && Group.multi_selected.length) {
    return Group.multi_selected.slice();
  }
  if (Group.first_selected) return [Group.first_selected];
  if (Group.selected) return [Group.selected];
  return [];
}

function isDescendantOfAnyGroup(node, groupSet) {
  let parent = node?.parent;
  while (parent && parent !== 'root') {
    if (groupSet.has(parent)) return true;
    parent = parent.parent;
  }
  return false;
}

/**
 * Return the active pivot targets:
 * - In bone-rigged formats (Bedrock/Generic): directly selected groups plus loose selected cubes.
 * - In non-bone formats (Java Block): ALL selected cubes plus any directly selected groups.
 */
function getPivotTargets() {
  const groups = getDirectlySelectedGroups();
  const selectedCubes =
    typeof Cube !== 'undefined' && Array.isArray(Cube.selected) ? Cube.selected.slice() : [];
  const boneRig = typeof Format !== 'undefined' && !!Format.bone_rig;

  if (boneRig && groups.length) {
    const groupSet = new Set(groups);
    const looseCubes = selectedCubes.filter((cube) => !isDescendantOfAnyGroup(cube, groupSet));
    return { groups, cubes: looseCubes };
  }

  return { groups, cubes: selectedCubes };
}

function getGroupDescendantElements(groups) {
  const elements = [];
  const seen = new Set();
  for (const group of groups) {
    if (typeof group.forEachChild === 'function') {
      group.forEachChild((child) => {
        if (typeof OutlinerElement !== 'undefined' && child instanceof OutlinerElement && !seen.has(child)) {
          seen.add(child);
          elements.push(child);
        } else if (typeof Cube !== 'undefined' && child instanceof Cube && !seen.has(child)) {
          seen.add(child);
          elements.push(child);
        }
      });
    }
  }
  return elements;
}

/**
 * Convert an outliner-space origin to display (scene-local) space for a non-bone group
 * when no group.mesh is attached to the scene.
 */
function outlinerToDisplayFallback(outlinerPoint) {
  const refCube =
    typeof Cube !== 'undefined' && Array.isArray(Cube.all)
      ? Cube.all.find((c) => c?.mesh?.parent && (!Format?.bone_rig || c.parent === 'root' || !c.parent))
      : null;

  if (refCube && typeof THREE !== 'undefined') {
    refCube.mesh.updateWorldMatrix(true, false);
    refCube.mesh.parent.updateWorldMatrix(true, false);
    const refWorld = new THREE.Vector3();
    refCube.mesh.getWorldPosition(refWorld);
    const refInParent = refCube.mesh.parent.worldToLocal(refWorld);
    const delta = [
      outlinerPoint[0] - refCube.origin[0],
      outlinerPoint[1] - refCube.origin[1],
      outlinerPoint[2] - refCube.origin[2],
    ];
    const targetInParent = new THREE.Vector3(
      refInParent.x + delta[0],
      refInParent.y + delta[1],
      refInParent.z + delta[2]
    );
    const targetWorld = refCube.mesh.parent.localToWorld(targetInParent);
    return TriCube.toSceneSpace(targetWorld);
  }

  return outlinerPoint.slice();
}

/**
 * Convert a display (scene-local) point to outliner space for a non-bone group
 * when no group.mesh is attached to the scene.
 */
function displayToOutlinerFallback(targetDisplay) {
  const refCube =
    typeof Cube !== 'undefined' && Array.isArray(Cube.all)
      ? Cube.all.find((c) => c?.mesh?.parent && (!Format?.bone_rig || c.parent === 'root' || !c.parent))
      : null;

  if (refCube && typeof THREE !== 'undefined') {
    refCube.mesh.updateWorldMatrix(true, false);
    refCube.mesh.parent.updateWorldMatrix(true, false);
    const targetWorld = new THREE.Vector3(...TriCube.toWorldSpace(targetDisplay));
    const refWorld = new THREE.Vector3();
    refCube.mesh.getWorldPosition(refWorld);
    const targetInParent = refCube.mesh.parent.worldToLocal(targetWorld);
    const refInParent = refCube.mesh.parent.worldToLocal(refWorld);
    const localDelta = targetInParent.sub(refInParent);
    return TriCube.cleanPivotVec3([
      refCube.origin[0] + localDelta.x,
      refCube.origin[1] + localDelta.y,
      refCube.origin[2] + localDelta.z,
    ]);
  }

  return TriCube.cleanPivotVec3(targetDisplay);
}

/**
 * Return the node's current pivot point in display (scene-local) space.
 */
function getNodePivotDisplay(node) {
  if (!node) return null;
  if (node.mesh?.parent && typeof THREE !== 'undefined') {
    node.mesh.updateWorldMatrix(true, false);
    const worldPos = new THREE.Vector3();
    node.mesh.getWorldPosition(worldPos);
    return TriCube.toSceneSpace(worldPos);
  }
  if (Array.isArray(node.origin)) {
    return outlinerToDisplayFallback(node.origin);
  }
  return null;
}

/**
 * Return the average current pivot point in display space across active targets.
 */
function getTargetsCurrentPivotDisplay(targets = getPivotTargets()) {
  const nodes = [...targets.groups, ...targets.cubes];
  if (!nodes.length) return null;
  let sum = [0, 0, 0];
  let count = 0;
  for (const node of nodes) {
    const p = getNodePivotDisplay(node);
    if (!p) continue;
    sum = TriCube.add(sum, p);
    count++;
  }
  if (!count) return null;
  return TriCube.scale(sum, 1 / count);
}

/**
 * Compute the new origin in node.origin's coordinate space corresponding to targetDisplay.
 */
function computeNodeNewOrigin(node, targetDisplay) {
  if (node?.mesh?.parent && typeof THREE !== 'undefined') {
    node.mesh.updateWorldMatrix(true, false);
    node.mesh.parent.updateWorldMatrix(true, false);

    const targetWorld = new THREE.Vector3(...TriCube.toWorldSpace(targetDisplay));
    const currentWorld = new THREE.Vector3();
    node.mesh.getWorldPosition(currentWorld);

    const targetInParent = node.mesh.parent.worldToLocal(targetWorld);
    const currentInParent = node.mesh.parent.worldToLocal(currentWorld);
    const localDelta = targetInParent.sub(currentInParent);

    return TriCube.cleanPivotVec3([
      node.origin[0] + localDelta.x,
      node.origin[1] + localDelta.y,
      node.origin[2] + localDelta.z,
    ]);
  }

  return displayToOutlinerFallback(targetDisplay);
}

function applyCubePivot(cube, targetDisplay) {
  const newOrigin = computeNodeNewOrigin(cube, targetDisplay);
  const beforeOrigin = cube.origin.slice();
  const order = typeof Format !== 'undefined' && Format.euler_order ? Format.euler_order : 'ZYX';

  if (typeof cube.transferOrigin === 'function') {
    cube.transferOrigin(newOrigin, true);
  }

  // Fallback if transferOrigin was unavailable or returned early without moving cube.origin
  if (
    TriCube.distance(cube.origin, newOrigin) > 0.001 &&
    TriCube.distance(cube.origin, beforeOrigin) <= 0.001
  ) {
    const next = TriCube.computeTransferredCubeBounds(
      cube.from,
      cube.to,
      beforeOrigin,
      newOrigin,
      cube.rotation,
      order
    );
    cube.origin.splice(0, 3, ...next.origin);
    cube.from.splice(0, 3, ...next.from);
    cube.to.splice(0, 3, ...next.to);
  }

  cube.preview_controller?.updateTransform?.(cube);
  cube.preview_controller?.updateGeometry?.(cube);
  return cube.origin.slice();
}

function applyGroupPivot(group, targetDisplay) {
  const newOrigin = computeNodeNewOrigin(group, targetDisplay);
  const beforeOrigin = Array.isArray(group.origin) ? group.origin.slice() : null;
  const boneRig = typeof Format !== 'undefined' && !!Format.bone_rig;

  if (boneRig && typeof group.transferOrigin === 'function') {
    group.transferOrigin(newOrigin);
  }

  if (
    Array.isArray(group.origin) &&
    beforeOrigin &&
    TriCube.distance(group.origin, newOrigin) > 0.001 &&
    TriCube.distance(group.origin, beforeOrigin) <= 0.001
  ) {
    group.origin.splice(0, 3, ...newOrigin);
  }

  group.preview_controller?.updateTransform?.(group);
  return Array.isArray(group.origin) ? group.origin.slice() : newOrigin;
}

/**
 * Transfer pivot of all currently selected targets to targetDisplay, wrapped in Undo.
 */
function setTargetsPivotToDisplayPoint(targetDisplay, targets = getPivotTargets()) {
  const { groups, cubes } = targets;
  if (!groups.length && !cubes.length) {
    return { applied: false, reason: 'no_selection' };
  }

  const descendantElements = groups.length ? getGroupDescendantElements(groups) : [];
  const affectedElements = Array.from(new Set([...cubes, ...descendantElements]));

  if (groups.length) {
    Undo.initEdit({
      outliner: true,
      elements: affectedElements,
    });
  } else {
    Undo.initEdit({
      elements: cubes,
    });
  }

  let lastOrigin = null;
  for (const group of groups) {
    lastOrigin = applyGroupPivot(group, targetDisplay);
  }
  for (const cube of cubes) {
    lastOrigin = applyCubePivot(cube, targetDisplay);
  }

  const viewOptions = {
    elements: affectedElements,
    element_aspects: { transform: true, geometry: true },
    selection: true,
  };
  if (groups.length) {
    viewOptions.groups = groups;
  }
  Canvas.updateView(viewOptions);

  Undo.finishEdit('Set pivot point');

  try {
    if (typeof Canvas !== 'undefined' && typeof Canvas.updateOrigin === 'function') {
      Canvas.updateOrigin();
    }
  } catch (_) {}
  try {
    if (typeof Transformer !== 'undefined' && typeof Transformer.updateSelection === 'function') {
      Transformer.updateSelection();
    }
  } catch (_) {}
  try {
    if (typeof updateSelection === 'function') {
      updateSelection();
    }
  } catch (_) {}
  if (typeof TickUpdates !== 'undefined') {
    TickUpdates.interface = true;
  }
  try {
    Preview?.selected?.render?.();
  } catch (_) {}

  const count = cubes.length || groups.length;
  const label =
    count === 1 ? (cubes[0] || groups[0]).name || 'element' : `${count} items`;

  return {
    applied: true,
    origin: lastOrigin,
    groupCount: groups.length,
    cubeCount: cubes.length,
    label,
  };
}

function registerPivot(TriCube) {
  TriCube.getPivotTargets = getPivotTargets;
  TriCube.getNodePivotDisplay = getNodePivotDisplay;
  TriCube.getTargetsCurrentPivotDisplay = getTargetsCurrentPivotDisplay;
  TriCube.computeNodeNewOrigin = computeNodeNewOrigin;
  TriCube.setTargetsPivotToDisplayPoint = setTargetsPivotToDisplayPoint;
}
