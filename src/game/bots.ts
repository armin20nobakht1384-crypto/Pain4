import { Config } from './config';
import { GridNav } from './nav';
import type {
  CommandDispatcher,
  IActorController,
  Monster,
  Survivor,
  Vec2,
  WorldView,
} from './types';

/**
 * Decoupled Bot AI Controller (A* Guided).
 *
 * Architectural guarantee:
 * - Zero mutations to core engine internals.
 * - Keeps all bot memory (path, retreat flag, room target, engaged HP) internal to BotController.
 * - Communicates solely via `dispatch(actorId, cmd)`, so it can be replaced or combined with
 *   a future WebSocket/multiplayer network controller without touching `engine.ts`.
 */
export function shouldRetargetDoor(engagedHp: number, currentHp: number, maxHp: number): boolean {
  return engagedHp - currentHp > maxHp * Config.MONSTER_RETARGET_DMG_PCT;
}

export class BotController implements IActorController {
  private readonly nav: GridNav;
  private readonly rng: () => number;
  private thinkT = 0;

  // Monster bot private AI state (never stored on engine's Monster entity)
  private monsterRoomId: number | null = null;
  private monsterEngagedHp: number = Config.MONSTERS[0].hp;
  private monsterRetreat = false;
  private monsterAvoidRoomId: number | null = null;
  private monsterAvoidT = 0;
  private monsterRoamPauseT = 0;
  private monsterPath: Vec2[] = [];
  private monsterLastX: number = Config.CENTER_X;
  private monsterLastY: number = Config.CENTER_Y;
  private monsterStuckT = 0;

  constructor(nav: GridNav, rng: () => number = Math.random) {
    this.nav = nav;
    this.rng = rng;
  }

  reset(): void {
    this.thinkT = 0;
    this.monsterRoomId = null;
    this.monsterEngagedHp = Config.MONSTERS[0].hp;
    this.monsterRetreat = false;
    this.monsterAvoidRoomId = null;
    this.monsterAvoidT = 0;
    this.monsterRoamPauseT = 0;
    this.monsterPath = [];
    this.monsterLastX = Config.CENTER_X;
    this.monsterLastY = Config.CENTER_Y;
    this.monsterStuckT = 0;
  }

  update(dt: number, world: WorldView, dispatch: CommandDispatcher): void {
    if (world.mode !== 'PLAYING') return;

    this.thinkT -= dt;
    const slow = this.thinkT <= 0;
    if (slow) this.thinkT = 0.45;

    for (const s of world.survivors) {
      if (s.isPlayer || !s.alive) continue;
      this.updateSurvivorBot(s, slow, world, dispatch);
    }

    const m = world.monster;
    if (m && !m.isPlayer && m.hp > 0) {
      this.updateMonsterBot(m, dt, slow, world, dispatch);
    }
  }

  private updateSurvivorBot(
    s: Survivor,
    slow: boolean,
    world: WorldView,
    dispatch: CommandDispatcher,
  ): void {
    // 1. Claim an empty room
    if (s.roomId === null && s.path.length === 0) {
      const open = world.rooms.filter((r) => r.ownerId === null);
      if (open.length > 0) {
        const pick = open[Math.floor(Math.random() * open.length)];
        dispatch(s.id, { type: 'walkToRoom', roomId: pick.id });
      }
      return;
    }

    // 2. Daylight Hunt steering
    if (s.isHunting && world.monster) {
      if (world.phase !== 'DAY' || world.phaseTimer <= 7.5) {
        dispatch(s.id, { type: 'toggleHunt' });
        return;
      }
      if (s.path.length === 0) {
        const m = world.monster;
        const dx = m.x - s.x;
        const dy = m.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d > 155) {
          dispatch(s.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
        } else if (d < 90 && d > 0.001) {
          dispatch(s.id, { type: 'moveVec', dx: -dx / d, dy: -dy / d });
        } else {
          dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
        }
      }
      return;
    }

    if (!slow || s.roomId === null) return;
    const r = world.rooms[s.roomId];
    if (!r) return;

    // 3. Coordinate Daylight Hunt
    if (world.phase === 'DAY' && world.phaseTimer > 11 && !s.isHunting && s.gunLv >= 1) {
      if (Math.random() < 0.4) {
        dispatch(s.id, { type: 'toggleHunt' });
        return;
      }
    }

    // 4. Smart Economy & Active Defense
    if (!r.doorBroken && r.doorHp < r.doorMaxHp * 0.78 && r.repairCd <= 0 && r.repairActiveT <= 0) {
      dispatch(s.id, { type: 'emergencyRepair' });
    } else if (!r.doorBroken && r.doorHp < r.doorMaxHp * 0.5) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'repair' });
    }

    const emp = r.slots.findIndex((sl) => !sl.building);
    const pr = r.slots.filter((sl) => sl.building && sl.building.kind === 'printer').length;
    const tu = r.slots.filter((sl) => sl.building && sl.building.kind === 'turret').length;
    const fr = r.slots.filter((sl) => sl.building && sl.building.kind === 'frost').length;
    const dr = r.slots.filter((sl) => sl.building && sl.building.kind === 'drone').length;
    const oc = r.slots.filter((sl) => sl.building && sl.building.kind === 'overclock').length;

    const nextDoorCost = Config.DOORS[r.doorLv + 1]?.cost ?? 9999;

    if (r.doorLv < 2 && s.cash >= nextDoorCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
    } else if (pr < 2 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'printer',
      });
    } else if (tu < 1 && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'turret',
      });
    } else if (fr < 1 && emp !== -1 && s.cash >= Config.FROST_COILS[0].cost && this.rng() < 0.45) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'frost',
      });
    } else if (dr < 1 && emp !== -1 && s.cash >= Config.REPAIR_DRONES[0].cost && this.rng() < 0.4) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'drone',
      });
    } else if (
      oc < 1 &&
      pr + tu + fr + dr >= 2 &&
      emp !== -1 &&
      s.cash >= Config.OVERCLOCK_NODES[0].cost &&
      this.rng() < 0.35
    ) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'overclock',
      });
    } else if (s.gunLv < 1 && s.cash >= Config.GUNS[1].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
    } else {
      const roll = this.rng();
      if (roll < 0.28) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
      } else if (roll < 0.5) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
      } else if (roll < 0.76 && emp !== -1) {
        const subRoll = this.rng();
        const kind =
          subRoll < 0.35
            ? 'turret'
            : subRoll < 0.6
              ? 'printer'
              : subRoll < 0.8
                ? 'frost'
                : 'drone';
        dispatch(s.id, {
          type: 'buyOrUpgrade',
          target: 'buildSlot',
          slotIdx: emp,
          kind,
        });
      } else {
        const bi = r.slots.findIndex((sl) => sl.building);
        if (bi !== -1) {
          dispatch(s.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: bi });
        }
      }
    }
  }

  private updateMonsterBot(
    m: Monster,
    dt: number,
    slow: boolean,
    world: WorldView,
    dispatch: CommandDispatcher,
  ): void {
    if (world.phase === 'PREP') return;

    // Reset stuck path (or nudge around Woods trees) if monster barely moved
    if (this.monsterPath.length > 0 || m.y < 0) {
      this.monsterStuckT += dt;
      if (this.monsterStuckT >= 0.45) {
        if (Math.hypot(m.x - this.monsterLastX, m.y - this.monsterLastY) < 5) {
          this.monsterPath = [];
        }
        this.monsterLastX = m.x;
        this.monsterLastY = m.y;
        this.monsterStuckT = 0;
      }
    } else {
      this.monsterStuckT = 0;
      this.monsterLastX = m.x;
      this.monsterLastY = m.y;
    }

    if (m.hp <= m.maxHp * Config.MONSTER_RETREAT_HP_PCT) this.monsterRetreat = true;
    if (this.monsterRetreat && m.hp >= m.maxHp * 0.72) this.monsterRetreat = false;

    const steerDirect = (tx: number, ty: number) => {
      const dx = tx - m.x;
      const dy = ty - m.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        // Slight perpendicular nudge if obstructed by a Woods tree trunk
        if (m.y < 0 && this.monsterStuckT > 0.25) {
          const perpX = -dy / d;
          const perpY = dx / d;
          const vx = dx / d + perpX * 0.65;
          const vy = dy / d + perpY * 0.65;
          const vm = Math.max(0.001, Math.hypot(vx, vy));
          dispatch(m.id, { type: 'moveVec', dx: vx / vm, dy: vy / vm });
        } else {
          dispatch(m.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
        }
      } else {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
    };

    const follow = (tx: number, ty: number) => {
      // Cursed Woods navigation: bridge cleanly across the North Woods Gate
      if (m.y < 0 && ty < 0) {
        this.monsterPath = [];
        steerDirect(tx, ty);
        return;
      }
      if (m.y >= 0 && ty < 0) {
        if (
          Math.abs(m.x - Config.WOODS_GATE_X) < Config.WOODS_GATE_HALF_W - 14 &&
          m.y < 95
        ) {
          this.monsterPath = [];
          steerDirect(Config.WOODS_GATE_X, -28);
          return;
        }
        tx = Config.WOODS_GATE_X;
        ty = Config.WOODS_GATE_Y;
      } else if (m.y < 0 && ty >= 0) {
        this.monsterPath = [];
        steerDirect(Config.WOODS_GATE_X, Config.WOODS_GATE_Y + 24);
        return;
      }

      if (this.monsterPath.length === 0) {
        this.monsterPath = this.nav.findPath(m.x, m.y, tx, ty, world.rooms, m, true);
      }
      if (this.monsterPath.length > 0) {
        const wp = this.monsterPath[0];
        const dx = wp.x - m.x;
        const dy = wp.y - m.y;
        const d = Math.hypot(dx, dy);
        if (d < 14) {
          this.monsterPath.shift();
        } else {
          dispatch(m.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
        }
      } else {
        steerDirect(tx, ty);
      }
    };

    if (world.phase === 'DAY') {
      if (Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) > 18) {
        follow(Config.CENTER_X, Config.CENTER_Y);
      } else {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
      if (m.hp < m.maxHp * 0.45 && m.skills.dash.cd <= 0) {
        dispatch(m.id, { type: 'useSkill', skill: 'dash' });
      }
      return;
    }

    // Night-Time Hunter Aggression: immediately prioritize ANY alive survivor outside a locked room (hallways or Cursed Woods)
    let exposedTarget: Survivor | null = null;
    let exposedDist = Number.POSITIVE_INFINITY;
    for (const s of world.survivors) {
      if (!s.alive) continue;
      const ownRoom = s.roomId !== null ? world.rooms[s.roomId] : null;
      const safelyInside =
        ownRoom &&
        !ownRoom.doorBroken &&
        s.x >= ownRoom.x + 6 &&
        s.x <= ownRoom.x + ownRoom.w - 6 &&
        s.y >= ownRoom.y + 6 &&
        s.y <= ownRoom.y + ownRoom.h - 6;
      if (safelyInside) continue;
      const d = Math.hypot(s.x - m.x, s.y - m.y);
      if (d < exposedDist) {
        exposedDist = d;
        exposedTarget = s;
      }
    }
    if (exposedTarget) {
      if (slow) this.monsterPath = [];
      this.monsterRoomId = null;
      this.monsterRoamPauseT = 0;
      this.monsterRetreat = false;
      follow(exposedTarget.x, exposedTarget.y);
      if (exposedDist < 220 && m.skills.frenzy.cd <= 0) {
        dispatch(m.id, { type: 'useSkill', skill: 'frenzy' });
      } else if (exposedDist > 160 && exposedDist < 420 && m.skills.dash.cd <= 0) {
        dispatch(m.id, { type: 'useSkill', skill: 'dash' });
      }
      return;
    }

    if (this.monsterRetreat) {
      if (Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) > 18) {
        follow(Config.CENTER_X, Config.CENTER_Y);
      } else {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
      if (m.hp < m.maxHp * 0.45 && m.skills.dash.cd <= 0) {
        dispatch(m.id, { type: 'useSkill', skill: 'dash' });
      }
      return;
    }

    const validRoom = (id: number) => {
      const r = world.rooms[id];
      return (
        Boolean(r) &&
        r.ownerId !== null &&
        world.survivors.some((s) => s.id === r.ownerId && s.alive)
      );
    };

    if (this.monsterAvoidT > 0) {
      this.monsterAvoidT = Math.max(0, this.monsterAvoidT - dt);
      if (this.monsterAvoidT <= 0) this.monsterAvoidRoomId = null;
    }

    if (this.monsterRoamPauseT > 0) {
      this.monsterRoamPauseT = Math.max(0, this.monsterRoamPauseT - dt);
      if (Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) > 48) {
        follow(Config.CENTER_X, Config.CENTER_Y);
      } else {
        dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
      return;
    }

    if (slow) {
      // Smart Retargeting: commit harder to breaking weak L1/L2 doors, break off fortified doors after >38% max HP loss
      if (this.monsterRoomId !== null && shouldRetargetDoor(this.monsterEngagedHp, m.hp, m.maxHp)) {
        const curRoom = world.rooms[this.monsterRoomId];
        const weakDoorAlmostBroken = Boolean(
          curRoom && !curRoom.doorBroken && curRoom.doorLv <= 1 && curRoom.doorHp < curRoom.doorMaxHp * 0.72,
        );
        if (weakDoorAlmostBroken) {
          if (m.skills.roar.cd <= 0) {
            dispatch(m.id, { type: 'useSkill', skill: 'roar' });
          }
          this.monsterEngagedHp = m.hp;
        } else {
          const otherRoomsExist = world.rooms.some(
            (r) => r.id !== this.monsterRoomId && validRoom(r.id),
          );
          const shouldBreakOff = otherRoomsExist ? this.rng() < 0.72 : this.rng() < 0.32;
          if (shouldBreakOff) {
            dispatch(m.id, { type: 'hiss' });
            this.monsterAvoidRoomId = this.monsterRoomId;
            this.monsterAvoidT = 7.5;
            this.monsterRoamPauseT = 1.4;
            this.monsterRoomId = null;
            this.monsterPath = [];
            this.monsterEngagedHp = m.hp;
            return;
          }
          if (m.skills.roar.cd <= 0) {
            dispatch(m.id, { type: 'useSkill', skill: 'roar' });
            this.monsterEngagedHp = m.hp;
          } else {
            this.monsterAvoidRoomId = this.monsterRoomId;
            this.monsterAvoidT = 6.0;
            this.monsterRoomId = null;
            this.monsterPath = [];
          }
        }
      }

      if (this.monsterRoomId === null || !validRoom(this.monsterRoomId)) {
        const validRooms = world.rooms.filter((r) => validRoom(r.id));
        const preferred =
          validRooms.length > 1 && this.monsterAvoidRoomId !== null
            ? validRooms.filter((r) => r.id !== this.monsterAvoidRoomId)
            : validRooms;

        let best: number | null = null;
        let bestScore = -9999;
        for (const r of preferred) {
          const turrets = r.slots.filter((sl) => sl.building && sl.building.kind === 'turret').length;
          const score =
            (r.doorBroken ? 220 : 0) -
            r.doorLv * 30 -
            turrets * 25 -
            Math.hypot(r.door.outX - m.x, r.door.outY - m.y) * 0.1 +
            (this.rng() - 0.5) * 18;
          if (score > bestScore) {
            bestScore = score;
            best = r.id;
          }
        }
        this.monsterRoomId = best;
        this.monsterEngagedHp = m.hp;
        this.monsterPath = [];
      }
    }

    if (this.monsterRoomId !== null) {
      const r = world.rooms[this.monsterRoomId];
      const owner = world.survivors.find((s) => s.id === r.ownerId && s.alive);
      if (r.doorBroken && owner) {
        follow(owner.x, owner.y);
      } else {
        const dDoor = Math.hypot(r.door.outX - m.x, r.door.outY - m.y);
        if (dDoor > 26) {
          follow(r.door.outX, r.door.outY);
        } else {
          dispatch(m.id, { type: 'moveVec', dx: 0, dy: 0 });
          if (m.skills.frenzy.cd <= 0) {
            dispatch(m.id, { type: 'useSkill', skill: 'frenzy' });
          }
        }
      }
    }
  }
}

/**
 * Drop-in no-op controller useful for tests or full-human multiplayer sessions.
 */
export class NoopController implements IActorController {
  reset(): void {}
  update(_dt: number, _world: WorldView, _dispatch: CommandDispatcher): void {}
}
