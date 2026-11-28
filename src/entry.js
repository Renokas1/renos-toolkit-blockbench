/**
 * Reno's Modeling Toolkit — Blockbench plugin entry (bundled into dist/reno_modeling_toolkit.js)
 */
function registerTriCubePlugin(TriCube) {
  Plugin.register('reno_modeling_toolkit', {
    title: "Reno's Modeling Toolkit",
    author: 'Renokas1',
    description:
      'Hard-surface & vehicle modeling toolkit for Java block models: oriented boxes, triangle UV fills, snap pivot, panel join, edge bridge, UV tools, hidden face removal, and tintindex controls',
    about:
      "Reno's Modeling Toolkit bundles Tri-Cube, Quad-Cube, Tri-Fill (with auto-compacting alpha-cutout atlas), Pivot Snap, Panel Join (Miter/Bevel), Edge Bridge/Loft, Lock UV Aspect Ratio, Arrange Selected Face UVs, Remove Hidden Faces, and Tint Index (tintindex: 0) tools.",
    icon: 'construction',
    version: PLUGIN_VERSION,
    variant: 'desktop',
    min_version: '5.0.0',
    tags: ['Minecraft: Java Edition'],
    onload() {
      if (typeof Tool !== 'function') {
        console.error(
          "[Reno's Modeling Toolkit] Blockbench Tool API missing — update Blockbench or reload the correct plugin file."
        );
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
        `%c[Reno's Modeling Toolkit] v${PLUGIN_VERSION} loaded OK`,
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
