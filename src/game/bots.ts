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

interface BotForestCrateView {
  id: number;
  x: number;
  y: number;
  radius: number;
  tier: 'wooden' | 'silver';
  zone: 1 | 2 | 3;
  hp: number;
  maxHp: number;
  broken: boolean;
}

interface BotForestPickupView {
  id: number;
  x: number;
  y: number;
  kind: 'cash' | 'soul_shards' | 'emeralds';
  amount: number;
  collectDelay: number;
  collected: boolean;
}

interface BotExtendedWorldView extends WorldView {
  forestCrates?: BotForestCrateView[];
  forestPickups?: BotForestPickupView[];
}

interface SurvivorBotMemory {
  path: Vec2[];
  repathT: number;
  targetCrateId: number | null;
  lastX: number;
  lastY: number;
  stuckT: number;
}

export class BotController implements IActorController {
  private readonly nav: GridNav;
  private readonly rng: () => number;
  private thinkT = 0;

  // Survivor bot private AI state
  private readonly survivorMem = new Map<string, SurvivorBotMemory>();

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
    this.survivorMem.clear();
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

  private getSurvivorMemory(s: Survivor): SurvivorBotMemory {
    let mem = this.survivorMem.get(s.id);
    if (!mem) {
      mem = {
        path: [],
        repathT: 0,
        targetCrateId: null,
        lastX: s.x,
        lastY: s.y,
        stuckT: 0,
      };
      this.survivorMem.set(s.id, mem);
    }
    return mem;
  }

  update(dt: number, world: WorldView, dispatch: CommandDispatcher): void {
    if (world.mode !== 'PLAYING') return;

    this.thinkT -= dt;
    const slow = this.thinkT <= 0;
    if (slow) this.thinkT = 0.45;

    const claimedInTick = new Set<number>();
    for (const sv of world.survivors) {
      if (sv.roomId !== null) claimedInTick.add(sv.roomId);
      if (sv.claimRoomId !== null) claimedInTick.add(sv.claimRoomId);
    }

    let botIdx = 0;
    for (const s of world.survivors) {
      if (s.isPlayer || !s.alive) continue;
      this.updateSurvivorBot(s, botIdx, dt, slow, world as BotExtendedWorldView, dispatch, claimedInTick);
      botIdx++;
    }

    const m = world.monster;
    if (m && !m.isPlayer && m.hp > 0) {
      this.updateMonsterBot(m, dt, slow, world as BotExtendedWorldView, dispatch);
    }
  }

  private isBotInsideRoom(s: Survivor, r: WorldView['rooms'][number]): boolean {
    return s.x >= r.x + 6 && s.x <= r.x + r.w - 6 && s.y >= r.y + 6 && s.y <= r.y + r.h - 6;
  }

  private steerSurvivorToPoint(
    s: Survivor,
    mem: SurvivorBotMemory,
    tx: number,
    ty: number,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
  ): void {
    const steerDirect = (px: number, py: number) => {
      const dx = px - s.x;
      const dy = py - s.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        if (s.y < 0 && mem.stuckT > 0.25) {
          const perpX = -dy / d;
          const perpY = dx / d;
          const vx = dx / d + perpX * 0.65;
          const vy = dy / d + perpY * 0.65;
          const vm = Math.max(0.001, Math.hypot(vx, vy));
          dispatch(s.id, { type: 'moveVec', dx: vx / vm, dy: vy / vm });
        } else {
          dispatch(s.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
        }
      } else {
        dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
    };

    // Both bot and target are in the Forest (y < 0)
    if (s.y < 0 && ty < 0) {
      mem.path = [];
      steerDirect(tx, ty);
      return;
    }

    // Bot is in the castle (y >= 0) and wants to enter the Forest (ty < 0)
    if (s.y >= 0 && ty < 0) {
      if (Math.abs(s.x - Config.WOODS_GATE_X) < Config.WOODS_GATE_HALF_W - 10 && s.y < 88) {
        mem.path = [];
        steerDirect(Config.WOODS_GATE_X, -32);
        return;
      }
      tx = Config.WOODS_GATE_X;
      ty = Config.WOODS_GATE_Y + 12;
    } else if (s.y < 0 && ty >= 0) {
      // Bot is in the Forest (y < 0) and wants to return into the castle (ty >= 0)
      mem.path = [];
      steerDirect(Config.WOODS_GATE_X, Config.WOODS_GATE_Y + 28);
      return;
    }

    if (mem.path.length === 0 || mem.repathT <= 0) {
      mem.path = this.nav.findPath(s.x, s.y, tx, ty, world.rooms, s, false);
      mem.repathT = 0.7;
    }
    if (mem.path.length > 0) {
      const wp = mem.path[0];
      const dx = wp.x - s.x;
      const dy = wp.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d < 12) {
        mem.path.shift();
      } else {
        dispatch(s.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
      }
    } else {
      steerDirect(tx, ty);
    }
  }

  private findForestObjective(
    s: Survivor,
    botIdx: number,
    world: BotExtendedWorldView,
  ):
    | { kind: 'pickup'; x: number; y: number }
    | { kind: 'crate'; crate: BotForestCrateView }
    | null {
    // 1. Check nearby dropped Forest Pickups (Cash, Soul Shards, Emeralds)
    const pickups = world.forestPickups;
    if (pickups && pickups.length > 0) {
      let bestPk: BotForestPickupView | null = null;
      let bestPkDist = 260;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (pk.collected || pk.collectDelay > 0.05) continue;
        const d = Math.hypot(pk.x - s.x, pk.y - s.y);
        if (d < bestPkDist) {
          bestPkDist = d;
          bestPk = pk;
        }
      }
      if (bestPk) {
        return { kind: 'pickup', x: bestPk.x, y: bestPk.y };
      }
    }

    // 2. Check nearby unopened Supply Crates or Cursed Emeralds
    for (let i = 0; i < world.lootCrates.length; i++) {
      const lc = world.lootCrates[i];
      if (!lc.opened && Math.hypot(lc.x - s.x, lc.y - s.y) < 165) {
        return { kind: 'pickup', x: lc.x, y: lc.y };
      }
    }
    for (let i = 0; i < world.woodsEmeralds.length; i++) {
      const em = world.woodsEmeralds[i];
      if (!em.collected && Math.hypot(em.x - s.x, em.y - s.y) < 185) {
        return { kind: 'pickup', x: em.x, y: em.y };
      }
    }

    // 3. Locate an unbroken Wooden or Silver Forest Crate
    const crates = world.forestCrates;
    if (crates && crates.length > 0) {
      let bestCrate: BotForestCrateView | null = null;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < crates.length; i++) {
        const fc = crates[i];
        if (fc.broken || fc.hp <= 0) continue;
        // Without a gun yet, prefer quick 20-HP Wooden Crates over 100-HP Silver Crates
        const silverPenalty = fc.tier === 'silver' && s.gunLv === 0 ? 220 : 0;
        const zonePenalty = fc.zone === 3 && world.phase === 'NIGHT' ? 140 : 0;
        // Spread bots across different crates using botIdx offset
        const spreadBias = ((fc.id + botIdx) % 3) * 18;
        const dist = Math.hypot(fc.x - s.x, fc.y - s.y);
        const score = dist + silverPenalty + zonePenalty + spreadBias;
        if (score < bestScore) {
          bestScore = score;
          bestCrate = fc;
        }
      }
      if (bestCrate) {
        return { kind: 'crate', crate: bestCrate };
      }
    }

    // Fallback to unopened supply crate anywhere in the forest
    for (let i = 0; i < world.lootCrates.length; i++) {
      const lc = world.lootCrates[i];
      if (!lc.opened) {
        return { kind: 'pickup', x: lc.x, y: lc.y };
      }
    }
    return null;
  }

  private updateSurvivorBot(
    s: Survivor,
    botIdx: number,
    dt: number,
    slow: boolean,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
    claimedInTick: Set<number>,
  ): void {
    // 1. Claim an empty room on match start
    if (s.roomId === null && s.path.length === 0) {
      const open = world.rooms.filter((r) => r.ownerId === null && !claimedInTick.has(r.id));
      const pool = open.length > 0 ? open : world.rooms.filter((r) => r.ownerId === null);
      if (pool.length > 0) {
        const pick = pool[Math.floor(this.rng() * pool.length)];
        claimedInTick.add(pick.id);
        dispatch(s.id, { type: 'walkToRoom', roomId: pick.id });
      }
      return;
    }

    if (s.roomId === null) return;
    const r = world.rooms[s.roomId];
    if (!r) return;

    const mem = this.getSurvivorMemory(s);
    mem.repathT = Math.max(0, mem.repathT - dt);
    mem.stuckT += dt;
    if (mem.stuckT >= 0.45) {
      if (Math.hypot(s.x - mem.lastX, s.y - mem.lastY) < 4) {
        mem.path = [];
      }
      mem.lastX = s.x;
      mem.lastY = s.y;
      mem.stuckT = 0;
    }

    const m = world.monster;
    const distToMonster =
      m && m.hp > 0 ? Math.hypot(m.x - s.x, m.y - s.y) : Number.POSITIVE_INFINITY;

    // Active Threat Shooting: fire at Monster or nearby Woodland Zombies whenever cooldown is ready
    if (s.shootCd <= 0 && s.gunLv > 0) {
      const monsterThreatNear =
        world.phase !== 'PREP' &&
        m &&
        m.hp > 0 &&
        (distToMonster <= 215 ||
          (this.isBotInsideRoom(s, r) && Math.hypot(m.x - r.door.x, m.y - r.door.y) <= 135));
      let zombieThreatNear = false;
      for (let zi = 0; zi < world.zombies.length; zi++) {
        const z = world.zombies[zi];
        if (z.alive && z.hp > 0 && Math.hypot(z.x - s.x, z.y - s.y) <= 195) {
          zombieThreatNear = true;
          break;
        }
      }
      if (monsterThreatNear || zombieThreatNear) {
        dispatch(s.id, { type: 'fireShotgun' });
      }
    }

    // 2. Determine whether this bot should actively loot the Forest or retreat to its room
    const nightCount = world.nightCount ?? 1;
    const isDesignatedLooter =
      world.phase === 'PREP' || world.phase === 'DAY'
        ? botIdx < 3 // Route 2-3 bots into the Forest during Prep and Day
        : nightCount <= 1
          ? botIdx < 2 // Route 2 bots into the Forest during Night 1
          : botIdx < 2 && s.cash < 130; // Later nights: loot if low on cash and safe

    const monsterApproaching =
      world.phase !== 'PREP' &&
      m &&
      m.hp > 0 &&
      (distToMonster < 250 || (m.y < 35 && distToMonster < 340));
    const lowHp = s.hp < s.maxHp * 0.5;
    const doorUnderAttack =
      world.phase !== 'PREP' && !r.doorBroken && r.doorHp < r.doorMaxHp * 0.82;
    const richEnoughAtNight =
      world.phase === 'NIGHT' && nightCount >= 2 && s.cash >= 165;

    const shouldRetreatToRoom =
      lowHp || monsterApproaching || doorUnderAttack || richEnoughAtNight;

    const objective =
      isDesignatedLooter && !shouldRetreatToRoom
        ? this.findForestObjective(s, botIdx, world)
        : null;

    if (objective) {
      if (s.isHunting) {
        dispatch(s.id, { type: 'toggleHunt' });
      }
      if (objective.kind === 'pickup') {
        this.steerSurvivorToPoint(s, mem, objective.x, objective.y, world, dispatch);
      } else {
        const fc = objective.crate;
        const dCrate = Math.hypot(fc.x - s.x, fc.y - s.y);
        if (s.y >= -8 || dCrate > 115) {
          // Move into the Forest within clean firing range of the crate
          const standY = Math.min(-18, fc.y + 72);
          this.steerSurvivorToPoint(s, mem, fc.x, standY, world, dispatch);
        } else {
          // In firing range of the crate: stop/aim and shoot until broken
          if (dCrate < 44) {
            const dx = s.x - fc.x;
            const dy = s.y - fc.y;
            const d = Math.max(1, Math.hypot(dx, dy));
            dispatch(s.id, { type: 'moveVec', dx: dx / d, dy: dy / d });
          } else {
            dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
          }
          if (s.shootCd <= 0) {
            dispatch(s.id, { type: 'fireShotgun' });
          }
        }
      }
    } else if (!this.isBotInsideRoom(s, r)) {
      // Sprint back to claimed room when Monster approaches, HP < 50%, or done looting
      if (s.y < 14) {
        this.steerSurvivorToPoint(
          s,
          mem,
          Config.WOODS_GATE_X,
          Config.WOODS_GATE_Y + 28,
          world,
          dispatch,
        );
      } else if (s.path.length === 0) {
        dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
      }
    } else if (Math.hypot(s.x - r.bed.x, s.y - r.bed.y) > 22 && s.path.length === 0) {
      dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
    } else if (s.vx !== 0 || s.vy !== 0) {
      dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
    }

    if (!slow) return;

    // 3. Smart Economy, Door Repairs & Logical Room/Turret/Bed Upgrades
    if (!r.doorBroken && r.doorHp < r.doorMaxHp * 0.82 && r.repairCd <= 0 && r.repairActiveT <= 0) {
      if (this.isBotInsideRoom(s, r)) {
        dispatch(s.id, { type: 'emergencyRepair' });
      }
    }
    if (!r.doorBroken && r.doorHp < r.doorMaxHp * 0.58) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'repair' });
    }

    // Equip Lv.1 Shotgun early so forest crate looting & door defense deal full shotgun damage
    if (s.gunLv < 1 && s.cash >= Config.GUNS[1].cost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
      return;
    }

    const emp = r.slots.findIndex((sl) => !sl.building);
    const pr = r.slots.filter((sl) => sl.building && sl.building.kind === 'printer').length;
    const tu = r.slots.filter((sl) => sl.building && sl.building.kind === 'turret').length;
    const fr = r.slots.filter((sl) => sl.building && sl.building.kind === 'frost').length;
    const dr = r.slots.filter((sl) => sl.building && sl.building.kind === 'drone').length;
    const oc = r.slots.filter((sl) => sl.building && sl.building.kind === 'overclock').length;

    const nextBedCost = Config.BEDS[r.bedLv + 1]?.cost ?? 99999;
    const nextDoorCost = Config.DOORS[r.doorLv + 1]?.cost ?? 99999;
    const nextGunCost = Config.GUNS[s.gunLv + 1]?.cost ?? 99999;

    if (r.bedLv < 1 && s.cash >= nextBedCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
    } else if (tu < 1 && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'turret',
      });
    } else if (r.doorLv < 2 && s.cash >= nextDoorCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
    } else if (r.bedLv < 2 && s.cash >= nextBedCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
    } else if (pr < 2 && emp !== -1 && s.cash >= Config.PRINTERS[0].cost) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'printer',
      });
    } else if (tu < 2 && emp !== -1 && s.cash >= Config.TURRETS[0].cost) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'turret',
      });
    } else if (fr < 1 && emp !== -1 && s.cash >= Config.FROST_COILS[0].cost && this.rng() < 0.5) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'frost',
      });
    } else if (dr < 1 && emp !== -1 && s.cash >= Config.REPAIR_DRONES[0].cost && this.rng() < 0.45) {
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
      this.rng() < 0.4
    ) {
      dispatch(s.id, {
        type: 'buyOrUpgrade',
        target: 'buildSlot',
        slotIdx: emp,
        kind: 'overclock',
      });
    } else if (s.gunLv < 2 && s.cash >= nextGunCost && this.rng() < 0.45) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'gun' });
    } else {
      // Upgrade existing turrets, printers, bed, or door logically
      const turretSlot = r.slots.findIndex(
        (sl) =>
          sl.building &&
          sl.building.kind === 'turret' &&
          Config.TURRETS[sl.building.lv + 1] &&
          s.cash >= Config.TURRETS[sl.building.lv + 1].cost,
      );
      if (turretSlot !== -1 && this.rng() < 0.55) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: turretSlot });
        return;
      }
      const roll = this.rng();
      if (roll < 0.3 && s.cash >= nextDoorCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
      } else if (roll < 0.58 && s.cash >= nextBedCost) {
        dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
      } else if (roll < 0.78 && emp !== -1) {
        const subRoll = this.rng();
        const kind =
          subRoll < 0.4
            ? 'turret'
            : subRoll < 0.65
              ? 'printer'
              : subRoll < 0.82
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
    world: BotExtendedWorldView,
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

    // Night-Time Hunter Aggression: immediately prioritize exposed survivors within range (or exposed player in woods)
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
      // Allow bots in deep forest (>420px away) to loot on Night 1 while Monster pressures castle rooms
      if (!s.isPlayer && s.y < -30 && d > 420 && (world.nightCount ?? 1) <= 1) continue;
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
        const isFirstNight = (world.nightCount ?? 1) <= 1;
        for (const r of preferred) {
          const turrets = r.slots.filter((sl) => sl.building && sl.building.kind === 'turret').length;
          const distToDoor = Math.hypot(r.door.outX - m.x, r.door.outY - m.y);
          const owner = world.survivors.find((s) => s.id === r.ownerId);
          // Avoid deterministically tunneling index 0 (human player) from center spawn on Night 1
          const night1PlayerGrace =
            isFirstNight && owner?.isPlayer && distToDoor > 80 && preferred.length > 1 ? -180 : 0;
          const score =
            (r.doorBroken ? 220 : 0) -
            r.doorLv * 30 -
            turrets * 25 -
            distToDoor * 0.1 +
            night1PlayerGrace +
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
