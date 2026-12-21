import type OlMap from "ol/Map";

/**
 * Class that turns the map's cursor into the pointing hand (see global.css).
 *
 * The cursor has to be set on OpenLayers' `.ol-viewport`, not on the map's
 * target element: global.css gives `.ol-viewport` `cursor: grab`, and a child's
 * own cursor beats one it would inherit, so an inline cursor on the target
 * never showed — every pin showed the grab hand.
 */
export const FEATURE_CURSOR_CLASS = "map-cursor-pointer";

/** Show the pointing hand while over something clickable, the grab hand otherwise. */
export function setFeatureCursor(map: OlMap, overFeature: boolean): void {
  map.getViewport().classList.toggle(FEATURE_CURSOR_CLASS, overFeature);
}
