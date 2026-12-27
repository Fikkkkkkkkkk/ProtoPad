/** Maps world to screen coordinates: screen = world * zoom + offset. */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

/** Zooms by `factor`, keeping the world point under screen point (sx, sy) fixed. */
export function zoomAt(view: Viewport, sx: number, sy: number, factor: number): Viewport {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
  const ratio = zoom / view.zoom;
  return { x: sx - (sx - view.x) * ratio, y: sy - (sy - view.y) * ratio, zoom };
}
