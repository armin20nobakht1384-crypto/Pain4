import { Config } from './config';
import type { Room, TileCoord, Vec2, WoodsTree } from './types';

export interface CollidableActor {
  id: string | number;
  x: number;
  y: number;
  radius: number;
}

/**
 * Single Source of Truth 18x32 Mansion Tile Map + North Cursed Woods Extension,
 * Corner-Safe A* Pathfinding (mansion interior) + Lightweight Woods Gate Bridging,
 * and Sub-Stepped Circle-vs-Tile-AABB + Circle-vs-Tree Collision Resolution.
 * Tile types: 0 = Corridor, 1 = Solid Wall, 2 = Room Floor, 3 = Doorway, 4 = Woods Gate.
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
        // Central cross corridor: cols 7..10 (160px) OR rows 14..17 (160px)
        if ((c >= 7 && c <= 10) || (r >= 14 && r <= 17)) {
          m[r][c] = 0;
          continue;
        }
        // Inner walls around the 4 rooms
        const isInnerV = c === 6 || c === 11;
        const isInnerH = r === 13 || r === 18;
        if (isInnerV || isInnerH) {
          m[r][c] = 1;
        } else {
          m[r][c] = 2; // Room interior
        }
      }
    }
    // Generous 2-tile-wide (80px) doorways facing central vertical corridor
    m[8][6] = 3;
    m[9][6] = 3;
    m[8][11] = 3;
    m[9][11] = 3;
    m[22][6] = 3;
    m[23][6] = 3;
    m[22][11] = 3;
    m[23][11] = 3;
    // Open full 4-tile-wide (160px) WOODS GATE archway spanning central corridor (cols 7..10, row 0)
    m[0][7] = 4;
    m[0][8] = 4;
    m[0][9] = 4;
    m[0][10] = 4;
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

  findPath(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    rooms: readonly Room[],
    actor: Pick<CollidableActor, 'id'>,
    isMonster: boolean,
  ): Vec2[] {
    // Lightweight gate bridging for Cursed Woods (zero heavy A* inside the woods)
    if (sy < 0 && ty < 0) {
      return [{ x: tx, y: ty }];
    }
    if (sy < 0 && ty >= 0) {
      const gatePt = { x: Config.WOODS_GATE_X, y: Config.WOODS_GATE_Y };
      const innerPath = this.findMansionPath(gatePt.x, gatePt.y, tx, ty, rooms, actor, isMonster);
      return [gatePt, ...innerPath];
    }
    if (sy >= 0 && ty < 0) {
      const gatePt = { x: Config.WOODS_GATE_X, y: Config.WOODS_GATE_Y };
      const toGate = this.findMansionPath(sx, sy, gatePt.x, gatePt.y, rooms, actor, isMonster);
      return [...toGate, { x: Config.WOODS_GATE_X, y: -24 }, { x: tx, y: ty }];
    }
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

    while (open.length > 0 && iters++ < 420) {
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
      // 1. Mansion tile collisions (only if overlapping mansion Y band [0..WORLD_H])
      if (ent.y + r > 0) {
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

      // 2. Cursed Woods bounds & tree circular collisions (when near/inside north woods)
      if (ent.y < 40) {
        if (ent.x < Config.WOODS_MIN_X + r) ent.x = Config.WOODS_MIN_X + r;
        if (ent.x > Config.WOODS_MAX_X - r) ent.x = Config.WOODS_MAX_X - r;
        if (ent.y < Config.WOODS_MIN_Y + r) ent.y = Config.WOODS_MIN_Y + r;

        // Prevent walking south past y=0 on the wider woods flanks outside the mansion walls
        if ((ent.x < 0 || ent.x > Config.WORLD_W) && ent.y > -r) {
          ent.y = -r;
        }

        // Smooth circular collision against stylized tree trunks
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
