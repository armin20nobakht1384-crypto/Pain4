import { Config } from './config';
import type { GamePhase, Vec2 } from './types';

export type ForestWing = 'north' | 'west' | 'east';

export interface ForestGateDef {
  readonly id: ForestWing;
  readonly label: string;
  readonly wingTitle: string;
  readonly x: number;
  readonly y: number;
  readonly insideX: number;
  readonly insideY: number;
  readonly outsideX: number;
  readonly outsideY: number;
  readonly axis: 'horizontal' | 'vertical';
  readonly halfSpan: number;
}

/**
 * Single Source of Truth for the 3 Forest Gates connecting the 6-Room Mansion
 * to the 3-Sided Cursed Forest (North, West, East).
 * South Gate (x=360, y=1280) remains exclusively anchored to the Hell Zone.
 */
export const FOREST_GATES: ReadonlyArray<ForestGateDef> = [
  {
    id: 'north',
    label: 'N · CANOPY',
    wingTitle: 'Whispering Canopy',
    x: Config.WOODS_GATE_X,
    y: 0,
    insideX: Config.WOODS_GATE_X,
    insideY: 36,
    outsideX: Config.WOODS_GATE_X,
    outsideY: -36,
    axis: 'horizontal',
    halfSpan: Config.WOODS_GATE_HALF_W,
  },
  {
    id: 'west',
    label: 'W · BRAMBLE',
    wingTitle: 'Bramble Hollow',
    x: 0,
    y: Config.WEST_GATE_Y,
    insideX: 38,
    insideY: Config.WEST_GATE_Y,
    outsideX: -38,
    outsideY: Config.WEST_GATE_Y,
    axis: 'vertical',
    halfSpan: Config.SIDE_GATE_HALF_H,
  },
  {
    id: 'east',
    label: 'E · GLADE',
    wingTitle: 'Sunken Glade',
    x: Config.WORLD_W,
    y: Config.EAST_GATE_Y,
    insideX: Config.WORLD_W - 38,
    insideY: Config.EAST_GATE_Y,
    outsideX: Config.WORLD_W + 38,
    outsideY: Config.EAST_GATE_Y,
    axis: 'vertical',
    halfSpan: Config.SIDE_GATE_HALF_H,
  },
];

export const FOREST_WING_ZONE_1_DEPTH = 170;
export const FOREST_WING_ZONE_2_DEPTH = 345;

export function getForestGateById(id: ForestWing): ForestGateDef {
  return FOREST_GATES.find((g) => g.id === id) ?? FOREST_GATES[0];
}

export function isPointInMansion(x: number, y: number): boolean {
  return x >= 0 && x <= Config.WORLD_W && y >= 0 && y <= Config.WORLD_H;
}

/**
 * True anywhere in the 3-sided Cursed Forest (North, West, or East wings),
 * strictly excluding the Mansion interior and the South Hell Zone.
 */
export function isPointInForest(x: number, y: number): boolean {
  if (y < 0) {
    return x >= Config.WOODS_MIN_X && x <= Config.WOODS_MAX_X && y >= Config.WOODS_MIN_Y;
  }
  if (y <= Config.WOODS_FLANK_MAX_Y && (x < 0 || x > Config.WORLD_W)) {
    return x >= Config.WOODS_MIN_X && x <= Config.WOODS_MAX_X;
  }
  return false;
}

/**
 * Classifies a world point into one of the three Cursed Forest wings, or null if inside Mansion/Hell Zone.
 */
export function getForestWing(x: number, y: number): ForestWing | null {
  if (!isPointInForest(x, y)) return null;
  if (x < 0 && y >= -110) return 'west';
  if (x > Config.WORLD_W && y >= -110) return 'east';
  return 'north';
}

/**
 * Radial distance outside the Mansion's outer perimeter [0..720] x [0..1280].
 * Returns 0 inside the Mansion, increasing smoothly across North, West, and East wings.
 */
export function getForestDepth(x: number, y: number): number {
  const dx = x < 0 ? -x : x > Config.WORLD_W ? x - Config.WORLD_W : 0;
  const dy = y < 0 ? -y : 0;
  return Math.hypot(dx, dy);
}

/**
 * Maps any point in the 3-sided forest into Zone 1 (Near), Zone 2 (Mid), or Zone 3 (Deep).
 */
export function getForestZoneFromPos(x: number, y: number): 1 | 2 | 3 {
  const depth = getForestDepth(x, y);
  if (depth <= FOREST_WING_ZONE_1_DEPTH) return 1;
  if (depth <= FOREST_WING_ZONE_2_DEPTH) return 2;
  return 3;
}

/**
 * Returns the closest of the 3 Forest Gates (North, West, East) to a given world coordinate.
 */
export function getNearestForestGate(x: number, y: number): ForestGateDef {
  let best = FOREST_GATES[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < FOREST_GATES.length; i++) {
    const g = FOREST_GATES[i];
    const d = Math.hypot(g.x - x, g.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = g;
    }
  }
  return best;
}

/**
 * Picks the optimal Forest Gate for transitioning between a start point (sx, sy)
 * and target point (tx, ty) where one is inside the Mansion and one is in the 3-sided Forest.
 */
export function pickBestTransitionGate(sx: number, sy: number, tx: number, ty: number): ForestGateDef {
  let best = FOREST_GATES[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 0; i < FOREST_GATES.length; i++) {
    const g = FOREST_GATES[i];
    const score = Math.hypot(g.x - sx, g.y - sy) + Math.hypot(tx - g.x, ty - g.y);
    if (score < bestScore) {
      bestScore = score;
      best = g;
    }
  }
  return best;
}

/**
 * Returns true if point (x, y) is near one of the 3 Forest Gate thresholds (for gate creak audio/VFX).
 */
export function getGateAtThreshold(x: number, y: number, pad = 22): ForestGateDef | null {
  for (let i = 0; i < FOREST_GATES.length; i++) {
    const g = FOREST_GATES[i];
    if (g.axis === 'horizontal') {
      if (Math.abs(y - g.y) <= pad && Math.abs(x - g.x) <= g.halfSpan) return g;
    } else {
      if (Math.abs(x - g.x) <= pad && Math.abs(y - g.y) <= g.halfSpan) return g;
    }
  }
  return null;
}

/**
 * Smooth dusk-to-night-to-dawn atmosphere factor in [0..1].
 * Eliminates jarring instant blackouts on phase transitions:
 * - PREP / DAY: 0 until final 6s -> smoothly ramps 0 -> 0.42 dusk warning
 * - NIGHT: eases 0.42 -> 1.0 over first 2.6s, then eases 1.0 -> 0.35 in final 2.5s before Dawn
 */
export function computeDuskNightFactor(phase: GamePhase, phaseTimer: number): number {
  if (phase === 'NIGHT') {
    const elapsed = Math.max(0, Config.NIGHT_TIME - phaseTimer);
    if (elapsed < 2.6) {
      const t = elapsed / 2.6;
      const smooth = t * t * (3 - 2 * t);
      return 0.42 + smooth * 0.58;
    }
    if (phaseTimer < 2.5) {
      const t = Math.max(0, phaseTimer / 2.5);
      const smooth = t * t * (3 - 2 * t);
      return 0.35 + smooth * 0.65;
    }
    return 1.0;
  }

  // PREP or DAY: calm daylight until the last 6s dusk ramp
  const duskWindow = 6.0;
  if (phaseTimer <= duskWindow) {
    const t = 1 - Math.max(0, phaseTimer) / duskWindow;
    const smooth = t * t * (3 - 2 * t);
    return smooth * 0.42;
  }
  return 0;
}

/**
 * Sawtooth night pacing curve: alternates high-pressure predator surges with brief 6s tactical breathers
 * so NIGHT feels tense and dramatic rather than flat or exhausting.
 */
export function computeSawtoothNightIntensity(
  elapsedInNight: number,
  nightCount: number,
): { surge: boolean; intensity01: number; speedMult: number } {
  const cycleLen = 15; // 9s SURGE + 6s PROWL breather
  const pos = ((elapsedInNight % cycleLen) + cycleLen) % cycleLen;
  const surge = pos < 9.0;
  const nightEscalation = Math.min(0.18, Math.max(0, nightCount - 1) * 0.05);
  if (surge) {
    const peak = Math.sin((pos / 9.0) * Math.PI);
    return {
      surge: true,
      intensity01: Math.min(1, 0.72 + peak * 0.28 + nightEscalation),
      speedMult: 1.04 + nightEscalation * 0.3,
    };
  }
  // Tactical breather: calmer prowling pace
  return {
    surge: false,
    intensity01: 0.32 + nightEscalation * 0.5,
    speedMult: 0.88,
  };
}

/**
 * Ensures any point spawned in the 3-sided forest stays clear of the Mansion footprint and within forest walls.
 */
export function clampToForestBounds(pt: Vec2, pad = 28): Vec2 {
  const x = Math.max(Config.WOODS_MIN_X + pad, Math.min(Config.WOODS_MAX_X - pad, pt.x));
  const maxY = x < 0 || x > Config.WORLD_W ? Config.WOODS_FLANK_MAX_Y - pad : Config.WOODS_MAX_Y - pad;
  const y = Math.max(Config.WOODS_MIN_Y + pad, Math.min(maxY, pt.y));
  return { x, y };
}
