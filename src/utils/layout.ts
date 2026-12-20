/** Shared layout geometry — keeps floating controls inside the open map area, clear of the sidebar. */
export const TOPBAR_H = 64; // h-16
export const SIDEBAR_W = 380;
export const GAP = 16;
/** Left edge of the open map area: sidebar + its margin + the same gap before floating controls. */
export const OPEN_LEFT = SIDEBAR_W + GAP * 2; // 412
/** Bottom of the open map area: the scrubber (84px) + its margin. */
export const OPEN_BOTTOM = 84 + GAP; // 100

/**
 * Padding used when fitting the route inside the open map area.
 * `top` clears the view-switcher pill, `bottom` clears the legend and action pills.
 */
export const MAP_PADDING = { top: 88, bottom: 112, left: 40, right: 40 };

/** Fit above the responsive preview and buttons, leaving usable space in landscape. */
export function routeFitPadding(map: HTMLElement) {
  const controls = map.closest("[data-route-map]")?.querySelector<HTMLElement>("[data-map-controls]");
  const height = map.clientHeight;
  if (!controls || !height) return MAP_PADDING;
  return {
    ...MAP_PADDING,
    top: Math.min(MAP_PADDING.top, Math.floor(height * 0.3)),
    bottom: Math.min(height - controls.offsetTop + GAP, Math.floor(height * 0.45)),
  };
}

export const RECENTER_EVENT = "drishti:recenter";
export const FIT_EVENT = "drishti:fit";
