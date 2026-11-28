# Reno's Modeling Toolkit

Hard-surface & vehicle modeling toolkit for Minecraft Java Block models.

**Author:** Renokas1

## Geometry & Placement Tools

- **Tri-Cube Tool (3 picks)** — Anchor corner + 2 edges on one face → oriented 1-unit-deep box.
- **Quad-Cube Tool (4 picks)** — 4 picks near a plane → best-fit rectangular box.
- **Tri-Fill Tool (3 picks)** — Zero-depth camera-facing triangle patch with an auto-baked alpha-cutout triangle sampled from Pick 1's UV, packed into a shared `tri_fill_atlas.png` (auto-frees slots on delete/undo and compacts atlases; manual **Tools → Compact Tri-Fill Atlases** also included).
- **Pivot Snap Tool (1 pick)** — Click any snapped corner, edge, or face to move the selected cube(s) or group pivot without moving geometry (`Alt+click` selects a cube).
- **Panel Join Tool (2 faces)** — Click two angled faces to extend/trim them flush at their seam (**Miter**) or insert `1–6` chamfer/curved corner cubes (**Bevel**). Keys: `M` = Miter/Bevel, `1–6` = segments, `+/-` = bevel size, `C` = smooth/linear.
- **Edge Bridge Tool (2 edges)** — Click two cube edges to bridge with `1` flat panel or `2–12` smoothly curved loft cubes. Keys: `1–9`/`+/-` = segments, `C` = smooth/linear, `F` = flip twist, `[/]` = depth.

### Snap Modifiers (Tri-Cube, Quad-Cube, Tri-Fill, Pivot Snap)

| Modifier | Snaps to |
|----------|----------|
| *(none)* | Nearest cube corner |
| **Shift** | Nearest cube edge |
| **Ctrl** | Raw face hit |

Press **Esc** to clear picks first, then exit the tool on a second press.

## UV Tools (UV Toolbar & Tools Menu)

- **Lock UV Aspect Ratio** — Toggle in the UV toolbar so changing UV Size X or Y scales the other axis proportionally.
- **Arrange Selected Face UVs** — 1-click spatial UV projection matching your selected faces' 3D layout, proportional sizes, and optimal `0°/90°/180°/270°` rotation.

## Optimization & Tint Tools

- **Remove Hidden Faces** (`Tools → Remove Hidden Faces`) — Conservatively removes faces buried inside solid opaque cubes or sealed cavities (transparent windows and `tri_fill` planes do not hide faces behind them), reports the count removed, and supports single-step `Ctrl+Z` Undo.
- **Tint Index Tools** — Batch **Set Tint (0)** / **Clear Tint** for selected cubes (`Tools`) or selected faces (`Tools` + UV toolbar), plus interactive **Tint Face Tool** with a live green overlay of all tinted faces (click = toggle face, `Shift+click` = tint cube, `Ctrl+click` = clear cube).
