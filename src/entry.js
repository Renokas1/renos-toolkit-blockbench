/**
 * Tri-Cube, Quad-Cube, Tri-Fill, Pivot Snap, Panel Join & Edge Bridge — Blockbench plugin entry
 */
function registerTriCubePlugin(TriCube) {
  Plugin.register('tri_cube_tool', {
    title: 'Tri-Cube Tools',
    author: 'Renokas1',
    description:
      'Oriented boxes, triangle UV fills, snap pivot, panel miter/bevel join, and edge-to-edge bridge loft for Java block models',
    about:
      'Tri-Cube (3 picks), Quad-Cube (4 picks), Tri-Fill (3 picks), Pivot Snap (1 pick), Panel Join (2 faces: Miter or Bevel), and Edge Bridge (2 edges: flat or curved loft).',
    icon: 'crop_square',
    version: PLUGIN_VERSION,
    variant: 'desktop',
    min_version: '5.0.0',
    tags: ['Minecraft: Java Edition'],
    onload() {
      if (typeof Tool !== 'function') {
        console.error('[Tri-Cube] Blockbench Tool API missing — update Blockbench or reload the correct plugin file.');
        return;
      }
      TriCube.registerTriCubeToolUi();
      TriCube.registerQuadCubeToolUi();
      TriCube.registerTriFillToolUi();
      TriCube.registerTriFillAtlasCleanup?.();
      TriCube.registerPivotSnapToolUi();
      TriCube.registerPanelJoinToolUi();
      TriCube.registerEdgeBridgeToolUi();
      TriCube.registerUvAspectLockUi?.();
      TriCube.registerUvArrangeActionUi?.();
      TriCube.registerHiddenFacesActionUi?.();
      TriCube.registerTintToolsUi?.();
      console.log(
        `%c[Tri-Cube] v${PLUGIN_VERSION} loaded OK`,
        'color:#33ff66;font-weight:bold',
        '— Tri-Cube, Quad-Cube, Tri-Fill, Pivot Snap, Panel Join, Edge Bridge, UV Tools, Remove Hidden Faces, Tint Tools'
      );
    },
    onunload() {
      TriCube.unregisterTriCubeToolUi?.();
      TriCube.unregisterQuadCubeToolUi?.();
      TriCube.unregisterTriFillToolUi?.();
      TriCube.unregisterTriFillAtlasCleanup?.();
      TriCube.unregisterPivotSnapToolUi?.();
      TriCube.unregisterPanelJoinToolUi?.();
      TriCube.unregisterEdgeBridgeToolUi?.();
      TriCube.unregisterUvAspectLockUi?.();
      TriCube.unregisterUvArrangeActionUi?.();
      TriCube.unregisterHiddenFacesActionUi?.();
      TriCube.unregisterTintToolsUi?.();
      TriCube.disposePickGizmo?.();
    },
  });
}
