# Tri-Cube Tools (Blockbench plugin)

**Author:** Renokas1

Create **oriented boxes** and **triangle UV fills** from clicks on existing geometry. Built for Minecraft Java Block models.

- **Tri-Cube** — 3 picks on one face (anchor + 2 edges)
- **Quad-Cube** — 4 picks near a plane; best-fit rectangular face, 1-unit depth
- **Tri-Fill** — 3 triangle corners; zero-depth camera-facing face with auto-baked alpha-cutout triangle texture atlas
- **Pivot Snap** — 1 pick; move the selected cube(s) or group pivot to any snapped corner, edge, or face point without moving geometry
- **Panel Join** — 2 faces; extend/trim two angled cubes flush at their seam (Miter) or add 1–6 chamfer/curved corner panels (Bevel)
- **Edge Bridge** — 2 edges; bridge two cube edges with 1 flat panel or 2–12 smoothly curved loft cubes
- **Lock UV Aspect Ratio** — toggle button in the UV toolbar; scales UV Size X and Y proportionally when either is changed
- **Arrange Selected Face UVs** — 1-click button in the UV toolbar & Tools menu; projects selected faces into UV space matching their 3D layout & orientation (auto-rotates 0°/90°/180°/270°) for easy painting
- **Remove Hidden Faces** — `Tools → Remove Hidden Faces`; deletes faces completely buried inside solid opaque cubes or sealed inside the model, reports how many were removed, and supports single-step `Ctrl+Z` Undo
- **Tint Index Tools** — set `"tintindex": 0` or clear it (`-1`) on selected cubes or selected faces (Tools menu + UV toolbar), plus **Tint Face Tool** with a live green overlay of all tinted faces and 1-click face toggling

## Install

```bash
npm install
npm run build
```

Load in Blockbench:

1. **Remove the old plugin** — Plugins → manage → delete/uninstall anything named **tri_cube** (the old broken copy). Do not use Dev Reload on it.
2. **File → Plugins → Load Plugin From File** → `dist/tri_cube_tool.js` (in this repo after build). Keep `dist/about.md` in the same folder — Blockbench reads it on dev reload.
3. Confirm in the console (F12): green **`[Tri-Cube] v0.6.1 loaded OK`** message.

Optional: `npm run install-plugin` copies the built file to your Blockbench plugins folder.

If you still see `setSelected` errors, Blockbench is running a stale copy — restart Blockbench and repeat step 1.

## Usage

### Tri-Cube (3 picks)

1. Open a **Java Block Model** project.
2. **Tools → Tri-Cube Tool** (toggle on).
3. Click three points:

| Step | Pick |
|------|------|
| 1 | Anchor corner |
| 2 | End of first edge from anchor |
| 3 | Anywhere on the **same face** (projects click onto that face; still snaps to corners when close) |

### Quad-Cube (4 picks)

1. **Tools → Quad-Cube Tool** (toggle on).
2. Click four points:

| Step | Pick |
|------|------|
| 1 | Anchor corner **on a cube** (UV/texture copied from this cube) |
| 2–3 | Anywhere near the target face plane |
| 4 | Anywhere on the plane (auto-projected onto the plane from picks 1–3) |

### Tri-Fill (3 picks)

1. **Tools → Tri-Fill Tool** (toggle on).
2. Click three **triangle corners**:

| Step | Pick |
|------|------|
| 1 | On a cube corner or face (**texture source**) |
| 2–3 | The other two corners of the triangle (same plane) |

Creates a **zero-depth** coplanar patch with **only the camera-facing face** enabled, and bakes an exact **alpha-cutout triangle** sampled from Pick 1's texture into a shared `tri_fill_atlas.png` texture (4×4 grid of 64×64 tiles).

### Pivot Snap (1 pick)

1. Select one or more cubes (or a group).
2. **Tools → Pivot Snap Tool** (toggle on).
3. Hover any cube corner, edge, or face (same snap modifiers as the other tools) and **click** to move the pivot point there without moving the geometry.
   - **Alt + click** a cube to switch the selected cube while staying in the tool (or click a cube directly if nothing is selected).

### Panel Join (2 faces)

1. **Tools → Panel Join Tool** (toggle on).
2. Click **Face A** on Cube A, then **Face B** on Cube B.
   - **Miter** (default): extends/trims both cubes cleanly to their 3D plane intersection seam.
   - **Bevel** (`M` key): trims both cubes back by the bevel size and generates `1–6` chamfer/curved corner cubes.
   - Keys: `M` = Miter/Bevel, `1–6` = bevel segments, `+/-` = bevel size, `C` = smooth/linear, `Esc` = cancel/exit.

### Edge Bridge (2 edges)

1. **Tools → Edge Bridge Tool** (toggle on).
2. Click **Edge A** on Cube A, then **Edge B** on Cube B.
   - Keys: `1–9` or `+/-` = segment count (`1` = flat panel, `2+` = smooth curved loft), `C` = smooth/linear, `F` = flip twist, `[/]` = depth (`0.25–2`), `Esc` = cancel/exit.

**Snap modifiers** (all tools)

| Modifier | Snaps to |
|----------|----------|
| *(none)* | Nearest cube corner |
| Shift | Nearest edge midpoint |
| Ctrl | Raw face hit (no snap) |

Press **Esc** to cancel — clears locked picks first, then exits the tool on a second press.

**Tri-Cube / Quad-Cube** create a box with pick-based width/height and **1 unit** depth (extruded inward). **Tri-Fill** uses **zero depth** and keeps only the face toward your current view.

## Development

Edit `src/`, then:

```bash
npm run build    # bundle → dist/tri_cube_tool.js
npm test         # math unit tests (no Blockbench needed)
```

Do not hand-edit `dist/tri_cube_tool.js` (generated).

## Architecture

```
src/
  math/vec3.js                  — vec3 helpers (testable)
  math/cube_from_points.js      — 3-point cube geometry
  math/triangle_from_points.js  — triangle fill geometry (zero depth)
  math/pivot_transfer.js        — rotated-cube pivot transfer math
  snap/pick_snap.js             — raycast + corner/edge snap
  blockbench/space.js           — placement, rotation, vertex snap
  blockbench/pivot.js           — target pivot resolution & transfer
  blockbench/copy_uv.js         — copy UV/texture from first pick
  blockbench/tri_fill_uv.js     — camera-facing single face setup
  preview/pick_gizmo.js         — ghost wireframe & pivot preview
  tool/tri_cube_tool.js         — 3-click box tool
  tool/quad_cube_tool.js        — 4-click box tool
  tool/tri_fill_tool.js         — 3-click triangle fill tool
  tool/pivot_snap_tool.js       — 1-click snap pivot tool
  entry.js                  — Plugin.register
```

## Docs

- [docs/DESIGN.md](docs/DESIGN.md) — UX, math, and roadmap

## Blockbench API

https://www.blockbench.net/wiki/docs/plugin/
