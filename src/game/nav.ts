import { Config } from './config';
import type { Room, TileCoord, Vec2, WoodsTree } from './types';
import {
  isPointInForest,
  pickBestTransitionGate,
} from './worldGeometry';

export interface CollidableActor {
  id: string | number;
  x: number;
  y: number;
  radius: number;
}

/**
 * Single Source of Truth 18x32 6-Room Mansion Tile Map + 3-Sided Cursed Forest (North, West, East),
 * Corner-Safe A* Pathfinding (mansion interior) + Multi-Gate Forest Bridging (North/West/East Gates),
 * and Sub-Stepped Circle-vs-Tile-AABB + Circle-vs-Tree Collision Resolution.
 * Tile types: 0 = Corridor, 1 = Solid Wall, 2 = Room Floor, 3 = Doorway, 4 = Forest/Hell Gate.
 */
export class GridNav {
  readonly cols = Config.COLS;
  readonly rows = Config.ROWS;
  readonly tile = Config.TILE;
  readonly map: Uint8Array[];
  private woodsTrees: readonly WoodsTree[] = [];

  constructor() {
    this.map = this.buildTileMap();
  }

  setWoodsTrees(trees: readonly WoodsTree[]): void {
    this.woodsTrees = trees;
  }

  private buildTileMap(): Uint8Array[] {
    const m = Array.from({ length: this.rows }, () => new Uint8Array(this.cols));
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        // Outer boundary walls
        if (r === 0 || r === this.rows - 1 || c === 0 || c === this.cols - 1) {
          m[r][c] = 1;
          continue;
        }
        // Central vertical spine corridor: cols 7..10 (160px wide)
        // Grand West-East Forest Corridor: rows 19..21 (120px tall)
        if ((c >= 7 && c <= 10) || (r >= 19 && r <= 21)) {
          m[r][c] = 0;
          continue;
        }
        // Inner vertical room walls (col 6 & col 11) and horizontal tier dividers (rows 9, 18, 22)
        const isInnerV = c === 6 || c === 11;
        const isInnerH = r === 9 || r === 18 || r === 22;
        if (isInnerV || isInnerH) {
          m[r][c] = 1;
        } else {
          m[r][c] = 2; // 6 equal 5x8 Room interiors (rows 1..8, 10..17, 23..30)
        }
      }
    }

    // 6 generous 2-tile-wide (80px) vertical doorways facing the central spine corridor
    // Tier 1 — North Rooms (0 & 1)
    m[4][6] = 3;
    m[5][6] = 3;
    m[4][11] = 3;
    m[5][11] = 3;
    // Tier 2 — Mid Rooms (2 & 3)
    m[13][6] = 3;
    m[14][6] = 3;
    m[13][11] = 3;
    m[14][11] = 3;
    // Tier 3 — South Rooms (4 & 5)
    m[26][6] = 3;
    m[27][6] = 3;
    m[26][11] = 3;
    m[27][11] = 3;

    // 1. NORTH FOREST GATE (cols 7..10, row 0 — 160px wide)
    m[0][7] = 4;
    m[0][8] = 4;
    m[0][9] = 4;
    m[0][10] = 4;

    // 2. WEST FOREST GATE (col 0, rows 19..21 — 120px wide)
    m[19][0] = 4;
    m[20][0] = 4;
    m[21][0] = 4;

    // 3. EAST FOREST GATE (col 17, rows 19..21 — 120px wide)
    m[19][17] = 4;
    m[20][17] = 4;
    m[21][17] = 4;

    return m;
  }

  toTile(x: number, y: number): TileCoord {
    return {
      c: Math.max(0, Math.min(this.cols - 1, Math.floor(x / this.tile))),
      r: Math.max(0, Math.min(this.rows - 1, Math.floor(y / this.tile))),
    };
  }

  tileCenter(c: number, r: number): Vec2 {
    return { x: (c + 0.5) * this.tile, y: (r + 0.5) * this.tile };
  }

  isTileBlocked(
    c: number,
    r: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return true;
    const val = this.map[r][c];
    if (val === 1) return true;
    if (val === 3) {
      for (const rm of rooms) {
        if (c === rm.doorCol && (r === rm.doorRows[0] || r === rm.doorRows[1])) {
          if (rm.doorBroken) return false;
          if (isMonster) return true;
          if (rm.ownerId === null || rm.ownerId === actor.id) return false;
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Computes a lightweight waypoint list between two points that are both inside the 3-sided forest,
   * automatically routing around the NW / NE outer mansion corners when moving between wings.
   */
  private buildForestToForestPath(sx: number, sy: number, tx: number, ty: number): Vec2[] {
    const startWest = sx < 0 && sy >= 0;
    const startEast = sx > Config.WORLD_W && sy >= 0;
    const goalWest = tx < 0 && ty >= 0;
    const goalEast = tx > Config.WORLD_W && ty >= 0;

    if (startWest && goalEast) {
      return [
        { x: -110, y: -95 },
        { x: Config.WORLD_W + 110, y: -95 },
        { x: tx, y: ty },
      ];
    }
    if (startEast && goalWest) {
      return [
        { x: Config.WORLD_W + 110, y: -95 },
        { x: -110, y: -95 },
        { x: tx, y: ty },
      ];
    }
    if ((startWest && ty < 0 && tx > 0) || (goalWest && sy < 0 && sx > 0)) {
      return [
        { x: -95, y: -95 },
        { x: tx, y: ty },
      ];
    }
    if ((startEast && ty < 0 && tx < Config.WORLD_W) || (goalEast && sy < 0 && sx < Config.WORLD_W)) {
      return [
        { x: Config.WORLD_W + 95, y: -95 },
        { x: tx, y: ty },
      ];
    }
    return [{ x: tx, y: ty }];
  }

  findPath(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): Vec2[] {
    const startInForest = isPointInForest(sx, sy);
    const goalInForest = isPointInForest(tx, ty);

    // 1. Both in the 3-sided Cursed Forest
    if (startInForest && goalInForest) {
      return this.buildForestToForestPath(sx, sy, tx, ty);
    }

    // 2. Returning from 3-sided Forest into the Mansion via best Forest Gate
    if (startInForest && !goalInForest) {
      const gate = pickBestTransitionGate(sx, sy, tx, ty);
      const approach = this.buildForestToForestPath(sx, sy, gate.outsideX, gate.outsideY);
      const innerPath = this.findMansionPath(
        gate.insideX,
        gate.insideY,
        tx,
        ty,
        rooms,
        actor,
        isMonster,
      );
      return [...approach, { x: gate.insideX, y: gate.insideY }, ...innerPath];
    }

    // 3. Heading from Mansion out into any wing of the 3-sided Forest via best Forest Gate
    if (!startInForest && goalInForest) {
      const gate = pickBestTransitionGate(sx, sy, tx, ty);
      const toGate = this.findMansionPath(
        sx,
        sy,
        gate.insideX,
        gate.insideY,
        rooms,
        actor,
        isMonster,
      );
      const outerLeg = this.buildForestToForestPath(gate.outsideX, gate.outsideY, tx, ty);
      return [...toGate, { x: gate.outsideX, y: gate.outsideY }, ...outerLeg];
    }

    // 4. Both inside Mansion
    return this.findMansionPath(sx, sy, tx, ty, rooms, actor, isMonster);
  }

  private findMansionPath(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): Vec2[] {
    const start = this.toTile(sx, sy);
    const goal = this.toTile(tx, ty);
    if (start.c === goal.c && start.r === goal.r) return [{ x: tx, y: ty }];

    const key = (c: number, r: number) => r * this.cols + c;
    const startK = key(start.c, start.r);
    const goalK = key(goal.c, goal.r);
    const total = this.cols * this.rows;

    const open: number[] = [startK];
    const inOpen = new Uint8Array(total);
    const closed = new Uint8Array(total);
    const gScore = new Float32Array(total).fill(1e9);
    const fScore = new Float32Array(total).fill(1e9);
    const cameFrom = new Int16Array(total).fill(-1);

    gScore[startK] = 0;
    fScore[startK] = Math.hypot(goal.c - start.c, goal.r - start.r);
    inOpen[startK] = 1;

    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ];

    let bestNode = startK;
    let bestDist = fScore[startK];
    let iters = 0;

    while (open.length > 0 && iters++ < 480) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
      }
      const cur = open[bestIdx];
      open.splice(bestIdx, 1);
      inOpen[cur] = 0;
      closed[cur] = 1;

      const cc = cur % this.cols;
      const cr = (cur - cc) / this.cols;
      const hCur = Math.hypot(goal.c - cc, goal.r - cr);
      if (hCur < bestDist) {
        bestDist = hCur;
        bestNode = cur;
      }
      if (cur === goalK) {
        bestNode = cur;
        break;
      }

      for (const [dc, dr, cost] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const nk = key(nc, nr);
        if (closed[nk]) continue;
        if (this.isTileBlocked(nc, nr, rooms, actor, isMonster)) continue;
        if (dc !== 0 && dr !== 0) {
          if (
            this.isTileBlocked(cc + dc, cr, rooms, actor, isMonster) ||
            this.isTileBlocked(cc, cr + dr, rooms, actor, isMonster)
          ) {
            continue;
          }
        }

        const tentG = gScore[cur] + cost;
        if (tentG < gScore[nk]) {
          cameFrom[nk] = cur;
          gScore[nk] = tentG;
          fScore[nk] = tentG + Math.hypot(goal.c - nc, goal.r - nr);
          if (!inOpen[nk]) {
            open.push(nk);
            inOpen[nk] = 1;
          }
        }
      }
    }

    const path: Vec2[] = [];
    let node = bestNode;
    while (node !== -1 && node !== startK) {
      const nc = node % this.cols;
      const nr = (node - nc) / this.cols;
      path.push(this.tileCenter(nc, nr));
      node = cameFrom[node];
    }
    path.reverse();
    if (bestNode === goalK && path.length > 0) {
      path[path.length - 1] = { x: tx, y: ty };
    }
    return path;
  }

  moveWithCollision(
    ent: CollidableActor,
    dx: number,
    dy: number,
    rooms: readonly Room[],
    isMonster: boolean,
  ): void {
    const dist = Math.hypot(dx, dy);
    if (dist < 0.0001) return;
    const steps = Math.max(1, Math.ceil(dist / 8));
    const sx = dx / steps;
    const sy = dy / steps;

    for (let s = 0; s < steps; s++) {
      ent.x += sx;
      ent.y += sy;
      this.resolveTileCollisions(ent, rooms, isMonster);
    }
  }

  private resolveTileCollisions(
    ent: CollidableActor,
    rooms: readonly Room[],
    isMonster: boolean,
  ): void {
    const r = ent.radius;
    const t = this.tile;
    for (let iter = 0; iter < 2; iter++) {
      // 1. Mansion tile collisions whenever entity overlaps the [0..WORLD_W] x [0..WORLD_H] footprint
      if (
        ent.x + r > 0 &&
        ent.x - r < Config.WORLD_W &&
        ent.y + r > 0 &&
        ent.y - r < Config.WORLD_H
      ) {
        const minC = Math.max(0, Math.floor((ent.x - r) / t));
        const maxC = Math.min(this.cols - 1, Math.floor((ent.x + r) / t));
        const minR = Math.max(0, Math.floor((ent.y - r) / t));
        const maxR = Math.min(this.rows - 1, Math.floor((ent.y + r) / t));

        for (let row = minR; row <= maxR; row++) {
          for (let col = minC; col <= maxC; col++) {
            if (!this.isTileBlocked(col, row, rooms, ent, isMonster)) continue;
            const bx = col * t;
            const by = row * t;
            const cx = Math.max(bx, Math.min(ent.x, bx + t));
            const cy = Math.max(by, Math.min(ent.y, by + t));
            const dx = ent.x - cx;
            const dy = ent.y - cy;
            const dSq = dx * dx + dy * dy;
            if (dSq < r * r) {
              if (dSq > 0.0001) {
                const d = Math.sqrt(dSq);
                const pen = r - d;
                ent.x += (dx / d) * pen;
                ent.y += (dy / d) * pen;
              } else {
                const dl = ent.x - bx;
                const dr = bx + t - ent.x;
                const dt = ent.y - by;
                const db = by + t - ent.y;
                const m = Math.min(dl, dr, dt, db);
                if (m === dl) ent.x = bx - r;
                else if (m === dr) ent.x = bx + t + r;
                else if (m === dt) ent.y = by - r;
                else ent.y = by + t + r;
              }
            }
          }
        }
      }

      // 2. 3-Sided Cursed Forest outer bounds & circular tree trunk collisions (North, West, East)
      if (ent.y < 40 || ent.x < 40 || ent.x > Config.WORLD_W - 40) {
        if (ent.x < Config.WOODS_MIN_X + r) ent.x = Config.WOODS_MIN_X + r;
        if (ent.x > Config.WOODS_MAX_X - r) ent.x = Config.WOODS_MAX_X - r;
        if (ent.y < Config.WOODS_MIN_Y + r) ent.y = Config.WOODS_MIN_Y + r;

        // Clean southern ridge wall on West & East forest flanks so Hell Zone stays exclusively South-Gate accessible
        if ((ent.x < 0 || ent.x > Config.WORLD_W) && ent.y > Config.WOODS_FLANK_MAX_Y - r) {
          ent.y = Config.WOODS_FLANK_MAX_Y - r;
        }

        // Smooth circular anti-stuck collision against stylized forest trees across all 3 wings
        for (let i = 0; i < this.woodsTrees.length; i++) {
          const tree = this.woodsTrees[i];
          const dx = ent.x - tree.x;
          const dy = ent.y - tree.y;
          const minDist = r + tree.r;
          const dSq = dx * dx + dy * dy;
          if (dSq < minDist * minDist) {
            if (dSq > 0.0001) {
              const d = Math.sqrt(dSq);
              const pen = minDist - d;
              ent.x += (dx / d) * pen;
              ent.y += (dy / d) * pen;
            } else {
              ent.y -= minDist;
            }
          }
        }
      }
    }
  }
}
