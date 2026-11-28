# Tri-Cube Tools

Oriented boxes and triangle UV fills for Java block models.

**Author:** Renokas1

## Tri-Cube (3 picks)

1. Open a **Java Block Model** project.
2. Enable **Tools → Tri-Cube Tool**.
3. Click three points on the same face:
   - **Pick 1** — anchor corner
   - **Pick 2** — end of the first edge from the anchor
   - **Pick 3** — anywhere on the same face

## Quad-Cube (4 picks)

1. Enable **Tools → Quad-Cube Tool**.
2. Click four points near the same plane:
   - **Pick 1** — anchor corner on a cube (UV copied from this cube)
   - **Picks 2–4** — anywhere near the face plane (pick 4 projects onto the plane from picks 1–3)

Both tools extrude **1 unit** inward. Width/height come from your picks.

## Tri-Fill (3 picks)

1. Enable **Tools → Tri-Fill Tool**.
2. Click **three corners of a triangular hole**:
   - **Pick 1** — on a cube (texture/UV sampled from this face)
   - **Picks 2–3** — the other triangle corners (same plane)

Creates a **zero-depth coplanar face** with **only the camera-facing side enabled**, and bakes an exact **alpha-cutout triangle** sampled from Pick 1's texture into a shared `tri_fill_atlas.png` atlas texture.

## Pivot Snap (1 pick)

1. Select one or more cubes (or a group).
2. Enable **Tools → Pivot Snap Tool**.
3. Click any snapped corner, edge, or face point to move the pivot there without moving the geometry.
   - **Alt + click** on a cube switches the selected cube without leaving the tool (or click any cube if nothing is selected).

## Panel Join (2 faces)

1. Enable **Tools → Panel Join Tool**.
2. Click two angled faces on different cubes:
   - **Miter mode** (default) — extends or trims both cubes so their outer faces meet flush at their seam.
   - **Bevel mode** (`M`) — trims both cubes back and inserts `1–6` chamfer or curved corner panels (`1–6` segments, `+/-` bevel size, `C` smooth/linear).

## Edge Bridge (2 edges)

1. Enable **Tools → Edge Bridge Tool**.
2. Click an edge on Cube A, then an edge on Cube B to bridge them with `1` flat panel or `2–12` smoothly curved loft cubes (`1–9` or `+/-` segments, `C` smooth/linear, `F` flip twist, `[/]` depth).

## Lock UV Aspect Ratio (UV Toolbar)

Toggle **Lock UV Aspect Ratio** (lock icon in the UV toolbar) so changing either UV Size X or UV Size Y scales the other axis proportionally.

## Arrange Selected Face UVs (UV Toolbar / Tools)

Select the faces you want to paint together (e.g. a multi-panel headlight) and click **Arrange Selected Face UVs** (grid icon in the UV toolbar) to project them into UV space matching their 3D layout, proportional sizes, and optimal 0°/90°/180°/270° rotation.

## Remove Hidden Faces (`Tools → Remove Hidden Faces`)

Removes faces that are impossible to see (completely covered by solid opaque cubes or sealed inside an opaque shell—transparent windows and `tri_fill` planes do not hide faces behind them), reports the exact count removed, and can be undone in one step with `Ctrl+Z`.

## Tint Index Tools (`Tools` / UV Toolbar)

- **Set Tint (0) / Clear Tint on Selected Cubes** — batch-sets `"tintindex": 0` or clears it (`-1`) across all active faces of selected cubes.
- **Set Tint (0) / Clear Tint on Selected Faces** — precise face-level buttons in both `Tools` and the **UV toolbar**.
- **Tint Face Tool** — highlights all tinted faces in green in the 3D viewport; click any face to toggle `tintindex: 0`, `Shift+click` to tint a whole cube, `Ctrl+click` to clear a whole cube.

### Snap modifiers (all tools)

| Modifier | Snaps to |
|----------|----------|
| *(none)* | Nearest cube corner |
| **Shift** | Nearest edge midpoint |
| **Ctrl** | Raw face hit (no snap) |

Press **Esc** to cancel — clears locked picks first, then exits the tool on a second press.

## Result

- **Tri-Cube / Quad-Cube:** box with pick-based width/height, 1-unit depth, inward extrusion.
- **Tri-Fill:** zero-depth patch, single camera-facing face enabled, texture from pick 1 (triangle atlas TBD).
- First pick group / UV copy matches the first pick’s cube when applicable.
