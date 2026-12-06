import type { Map as MapLibreMap } from "maplibre-gl";
import {
  TerraDraw, TerraDrawLineStringMode, TerraDrawModeUndoRedo, TerraDrawPointMode, TerraDrawPolygonMode,
  TerraDrawRenderMode, TerraDrawSelectMode, ValidateNotSelfIntersecting,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";

const INK = "#0f4c4a";
const ACCENT = "#f2631c";
const WHITE = "#ffffff";

/**
 * Terra Draw is used for drawing new shapes and for editing one saved shape at a time.
 * Saved features are rendered by our own MapLibre layers; "static" mode leaves the map alone.
 * Terra Draw is MapLibre-adapter based (not a Leaflet plugin), as required for MapLibre GL.
 */
export function createDraw(map: MapLibreMap): TerraDraw {
  // midpoints.draggable: pressing and dragging the dot between two vertices inserts a vertex and moves it in one gesture.
  const handles = { draggable: true, coordinates: { midpoints: { draggable: true }, draggable: true, deletable: true } };
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawRenderMode({ modeName: "static", styles: {} }),
      new TerraDrawPointMode({ styles: { pointColor: ACCENT, pointWidth: 8, pointOutlineColor: WHITE, pointOutlineWidth: 2 } }),
      new TerraDrawLineStringMode({
        showCoordinatePoints: true,
        styles: { lineStringColor: ACCENT, lineStringWidth: 3, closingPointColor: INK, closingPointWidth: 7, closingPointOutlineColor: WHITE, closingPointOutlineWidth: 2, coordinatePointColor: ACCENT, coordinatePointWidth: 5 },
      }),
      new TerraDrawPolygonMode({
        styles: { fillColor: ACCENT, fillOpacity: 0.2, outlineColor: ACCENT, outlineWidth: 3, closingPointColor: INK, closingPointWidth: 7, closingPointOutlineColor: WHITE, closingPointOutlineWidth: 2 },
        // A polygon that crosses itself is refused when finished; the database would reject it too.
        validation: (feature, context) => (context.updateType === "finish" ? ValidateNotSelfIntersecting(feature) : { valid: true }),
      }),
      new TerraDrawSelectMode({
        // Terra Draw's default Delete/rotate/scale keys act on the whole shape; reshaping here should only move,
        // add and remove vertices, so those shortcuts are switched off.
        keyEvents: { deselect: null, delete: null, rotate: null, scale: null },
        flags: { point: { feature: { draggable: true } }, linestring: { feature: handles }, polygon: { feature: handles } },
        styles: {
          selectedPointColor: ACCENT, selectedPointWidth: 9, selectedPointOutlineColor: WHITE, selectedPointOutlineWidth: 2,
          selectedLineStringColor: ACCENT, selectedLineStringWidth: 4,
          selectedPolygonColor: ACCENT, selectedPolygonFillOpacity: 0.2, selectedPolygonOutlineColor: ACCENT, selectedPolygonOutlineWidth: 3,
          selectionPointColor: WHITE, selectionPointOutlineColor: ACCENT, selectionPointOutlineWidth: 3, selectionPointWidth: 7,
          midPointColor: ACCENT, midPointOutlineColor: WHITE, midPointOutlineWidth: 2, midPointWidth: 5,
        },
      }),
    ],
    undoRedo: { modeLevel: new TerraDrawModeUndoRedo() },
  });
  draw.start();
  return draw;
}

/**
 * Terra Draw has no public "finish" call, but finishes a line/polygon on Enter (keyup on the map element).
 * Touch devices have no Enter key, so the toolbar's Finish button sends the same event.
 */
export function finishDrawingViaKeyboard(map: MapLibreMap): void {
  map.getCanvas().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
}
