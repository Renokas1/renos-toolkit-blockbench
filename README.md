# Reno's Modeling Toolkit (Blockbench plugin)

**Author:** Renokas1

A hard-surface & vehicle modeling toolkit built for **Minecraft Java Block models** in Blockbench 5+.

### Geometry & Placement Tools
- **Tri-Cube Tool** — 3 picks on one face (anchor + 2 edges) to create an oriented 1-unit-deep box
- **Quad-Cube Tool** — 4 picks near a plane; best-fit rectangular face, 1-unit depth
- **Tri-Fill Tool** — 3 triangle corners; zero-depth camera-facing patch with auto-baked alpha-cutout triangle texture packed into a shared auto-compacting `tri_fill_atlas.png` (plus **Compact Tri-Fill Atlases**)
- **Pivot Snap Tool** — 1 click on any snapped corner, edge, or face to move the selected cube(s) or group pivot without moving geometry
- **Panel Join Tool** — 2 angled faces; extend/trim both cubes flush at their 3D seam (**Miter**) or trim and insert 1–6 chamfer/curved corner panels (**Bevel**)
- **Edge Bridge Tool** — 2 cube edges; bridge with 1 flat panel or 2–12 smoothly curved loft cubes (bumper corners, wheel arches, boat hulls)

### UV Tools (UV Toolbar & Tools Menu)
- **Lock UV Aspect Ratio** — toggle in the UV toolbar so changing UV Size X or Y scales the other axis proportionally
- **Arrange Selected Face UVs** — 1-click spatial UV projection matching your selected faces' 3D layout, proportional sizes, and optimal 0°/90°/180°/270° rotation

### Optimization & Tint Tools
- **Remove Hidden Faces** — conservatively removes impossible-to-see faces buried inside solid opaque cubes or sealed cavities (respects transparent windows & `tri_fill` planes), reports the exact count, and supports single-step `Ctrl+Z` Undo
- **Tint Index Tools** — set `"tintindex": 0` or clear it (`-1`) on selected cubes or selected faces (Tools menu + UV toolbar), plus interactive **Tint Face Tool** with a live green overlay of all tinted faces

---

## Install

```bash
npm install
npm run build
```

Load in Blockbench:

1. **Remove any old copy** — Plugins → Installed → uninstall `tri_cube` or `tri_cube_tool` if previously loaded.
2. **File → Plugins → Load Plugin From File** → `dist/reno_modeling_toolkit.js` (keep `dist/about.md` in the same folder for dev reload).
3. Confirm in the console (F12): green **`[Reno's Modeling Toolkit] v1.0.0 loaded OK`** message.

Optional: `npm run install-plugin` copies the built plugin to your Blockbench plugins folder and removes legacy copies.

---

## Usage & Shortcuts

### Snap Modifiers (Tri-Cube, Quad-Cube, Tri-Fill, Pivot Snap)

| Modifier | Snaps to |
|----------|----------|
| *(none)* | Nearest cube corner (blue) |
| **Shift** | Nearest cube edge (orange) |
| **Ctrl** | Raw face hit (red) |

Press **Esc** to clear locked picks first, then exit the tool on a second press.

### Panel Join Tool (2 faces)
- Click **Face A**, hover **Face B** for live wireframe preview, click to apply.
- `M` / `B` = toggle **Miter** / **Bevel**, `1–6` = bevel segments, `+/-` (or `[/]`) = bevel size, `C` = smooth/linear.

### Edge Bridge Tool (2 edges)
- Click **Edge A**, hover **Edge B** for live loft preview, click to create.
- `1–9` or `+/-` = segment count (`1` = flat, `2–12` = curved arc), `C` = smooth/linear, `F` = flip twist, `[/]` = depth (`0.25–2`).

### Pivot Snap Tool (1 pick)
- Select one or more cubes (or a group) and click any snapped corner, edge, or face to move the pivot without moving geometry.
- **Alt + click** a cube to switch selection while staying in the tool (or click any cube if nothing is selected).

### Tri-Fill Tool (3 picks)
- Pick 3 corners of a triangular gap (first pick on a cube for source UV color sampling).
- Bakes an exact alpha-cutout triangle into `tri_fill_atlas.png` (4×4 grid of 64×64 padded tiles).
- Undo (`Ctrl+Z`) reverts both the cube and atlas tile; deleting a `tri_fill` automatically frees its slot and compacts extra atlases (also available anytime via **Tools → Compact Tri-Fill Atlases**).

### UV Tools (UV Toolbar)
- **Lock UV Aspect Ratio** (lock icon) — keeps UV width/height ratio locked during UV size edits.
- **Arrange Selected Face UVs** (grid icon) — projects selected faces from the current view into UV space for continuous painting.

### Remove Hidden Faces & Tint Tools
- **Tools → Remove Hidden Faces** — removes invisible internal faces in one undoable step.
- **Tools → Set Tint (0) / Clear Tint on Selected Cubes** — batch cube tinting.
- **UV Toolbar / Tools → Set Tint (0) / Clear Tint on Selected Faces** — exact face-level tinting.
- **Tools → Tint Face Tool** — green overlay shows all tinted faces; click = toggle face, `Shift+click` = tint cube, `Ctrl+click` = clear cube.

---

## Development

Edit `src/`, then:

```bash
npm run build    # bundle → dist/reno_modeling_toolkit.js
npm test         # unit tests (no Blockbench needed)
```

Do not hand-edit `dist/reno_modeling_toolkit.js` (generated).

## Architecture

```
src/
  math/vec3.js                  — vec3 helpers
  math/cube_from_points.js      — 3-point cube geometry
  math/cube_from_four_points.js — 4-point best-fit cube geometry
  math/triangle_from_points.js  — triangle fill, UV projection, rasterizer, atlas math
  math/pivot_transfer.js        — rotated-cube pivot transfer math
  math/edge_bridge.js           — circular-arc Hermite edge bridge/loft math
  math/panel_join.js            — 3D plane intersection miter & bevel math
  math/uv_aspect.js             — proportional UV scaling math
  math/uv_arrange.js            — view-projected spatial UV arrangement math
  math/hidden_faces.js          — OBB containment & hemisphere ray occlusion math
  snap/pick_snap.js             — raycast + corner/edge/face pickers
  blockbench/space.js           — cube placement, rotation, alignment
  blockbench/pivot.js           — target pivot resolution & transfer
  blockbench/copy_uv.js         — copy UV/texture from reference cube
  blockbench/tri_fill_uv.js     — shared triangle atlas baker, cleanup & compactor
  blockbench/uv_aspect_lock.js  — UV toolbar aspect-ratio lock toggle
  blockbench/uv_arrange_action.js — UV toolbar & Tools spatial UV arrange action
  blockbench/hidden_faces_action.js — Remove Hidden Faces action
  blockbench/tint_tools.js      — cube/face tint actions & Tint Face Tool
  blockbench/scene_space.js     — world/scene coordinate helpers
  preview/pick_gizmo.js         — viewport markers, ghost wireframes & overlays
  tool/tri_cube_tool.js         — 3-click box tool
  tool/quad_cube_tool.js        — 4-click box tool
  tool/tri_fill_tool.js         — 3-click triangle fill tool
  tool/pivot_snap_tool.js       — 1-click snap pivot tool
  tool/panel_join_tool.js       — 2-face miter/bevel tool
  tool/edge_bridge_tool.js      — 2-edge bridge/loft tool
  entry.js                      — Plugin.register('reno_modeling_toolkit', ...)
```
