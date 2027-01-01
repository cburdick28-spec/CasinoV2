import type { Prop } from "./world";
import { MP_COLLIDERS } from "./rooms/accessories/layout";

/**
 * Solid circles for decor that stands in walkable space (the Multiplayer salon's furniture). world.ts spreads this into PROPS,
 * so the player controller, the minimap and the clearance checks all see it. Pure data: see rooms/accessories/layout.ts.
 * The four original rooms' extra accessories (banners, bunting, neon art, bar-top props) hang on walls and ceilings or sit on
 * existing counters, so they add nothing here.
 */
export const DECOR_PROPS: Prop[] = MP_COLLIDERS;
