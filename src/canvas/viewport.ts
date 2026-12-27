import type { Rect, Size } from './placement';

/** Maps world to screen coordinates: screen = world * zoom + offset. */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
const FIT_MARGIN = 40;

/** Shows all of an area of the world in the middle of the screen, shrinking it if it does not fit. */
export function fitTo(area: Rect, screen: Size): Viewport {
  const room = (length: number) => Math.max(1, length - 2 * FIT_MARGIN);
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(1, room(screen.width) / area.width, room(screen.height) / area.height),
  );
  return {
    x: screen.width / 2 - (area.x + area.width / 2) * zoom,
    y: screen.height / 2 - (area.y + area.height / 2) * zoom,
    zoom,
  };
}

/** Zooms by `factor`, keeping the world point under screen point (sx, sy) fixed. */
export function zoomAt(view: Viewport, sx: number, sy: number, factor: number): Viewport {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
  const ratio = zoom / view.zoom;
  return { x: sx - (sx - view.x) * ratio, y: sy - (sy - view.y) * ratio, zoom };
}
