import { Config } from './config';
import { GridNav } from './nav';
import {
  getForestWing,
  getNearestForestGate,
  isPointInForest,
  type ForestWing,
} from './worldGeometry';
import type {
  BotMood,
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

type BotPersonality = 'CAUTIOUS' | 'GREEDY' | 'NERVOUS';

interface SurvivorBotMemory {
  personality: BotPersonality;
  econThinkT: number;
  econInterval: number;
  mood: BotMood;
  moodAlertCdT: number;
  glanceCdT: number;
  weaveSeed: number;
  weaveT: number;
  repairReactT: number;
  repairPending: boolean;
  path: Vec2[];
  repathT: number;
  targetCrateId: number | null;
  lastX: number;
  lastY: number;
  stuckT: number;
  steerX: number;
  steerY: number;
  activeThreatKey: string | null;
  threatReactT: number;
  fleeCommitted: boolean;
  fleePending: boolean;
  fleeReactT: number;
  lastObjectiveKey: string | null;
  targetSwitchT: number;
  lootPauseT: number;
  crateAimDelayT: number;
  crateEngagedId: number | null;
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

  private nextReactionDelay(personality: BotPersonality = 'CAUTIOUS'): number {
    // Natural human reaction window: 0.32s - 0.78s tailored by personality
    if (personality === 'NERVOUS') return 0.28 + this.rng() * 0.34;
    if (personality === 'GREEDY') return 0.44 + this.rng() * 0.36;
    return 0.36 + this.rng() * 0.36;
  }

  private getSurvivorMemory(s: Survivor, botIdx = 0): SurvivorBotMemory {
    let mem = this.survivorMem.get(s.id);
    if (!mem) {
      const personalities: readonly BotPersonality[] = ['CAUTIOUS', 'GREEDY', 'NERVOUS'];
      const personality = personalities[(botIdx + Math.floor(this.rng() * 3)) % personalities.length];
      const econInterval =
        personality === 'GREEDY'
          ? 0.44 + this.rng() * 0.22
          : personality === 'NERVOUS'
            ? 0.52 + this.rng() * 0.28
            : 0.48 + this.rng() * 0.26;
      mem = {
        personality,
        // Stagger initial decision clock so bots NEVER upgrade or react in synchronized lockstep
        econThinkT: 0.15 + this.rng() * 0.75 + botIdx * 0.17,
        econInterval,
        mood: 'CALM',
        moodAlertCdT: 0,
        glanceCdT: 0.6 + this.rng() * 0.9,
        weaveSeed: this.rng() * 6.283,
        weaveT: 0,
        repairReactT: 0,
        repairPending: false,
        path: [],
        repathT: 0,
        targetCrateId: null,
        lastX: s.x,
        lastY: s.y,
        stuckT: 0,
        steerX: 0,
        steerY: 0,
        activeThreatKey: null,
        threatReactT: 0,
        fleeCommitted: false,
        fleePending: false,
        fleeReactT: 0,
        lastObjectiveKey: null,
        targetSwitchT: 0,
        lootPauseT: 0,
        crateAimDelayT: 0,
        crateEngagedId: null,
      };
      this.survivorMem.set(s.id, mem);
    }
    return mem;
  }

  private applySmoothSteer(
    s: Survivor,
    mem: SurvivorBotMemory,
    desiredX: number,
    desiredY: number,
    dt: number,
    dispatch: CommandDispatcher,
  ): void {
    const stopping = Math.hypot(desiredX, desiredY) < 0.05;
    const blend = Math.min(1, dt * (stopping ? 9.5 : 6.2));
    mem.steerX += (desiredX - mem.steerX) * blend;
    mem.steerY += (desiredY - mem.steerY) * blend;
    const mag = Math.hypot(mem.steerX, mem.steerY);
    if (mag < 0.04) {
      mem.steerX = 0;
      mem.steerY = 0;
      dispatch(s.id, { type: 'moveVec', dx: 0, dy: 0 });
      return;
    }
    const clampScale = mag > 1 ? 1 / mag : 1;
    dispatch(s.id, {
      type: 'moveVec',
      dx: mem.steerX * clampScale,
      dy: mem.steerY * clampScale,
    });
  }

  update(dt: number, world: WorldView, dispatch: CommandDispatcher): void {
    if (world.mode !== 'PLAYING') return;

    this.thinkT -= dt;
    const slow = this.thinkT <= 0;
    if (slow) this.thinkT = 0.54;

    const claimedInTick = new Set<number>();
    for (const sv of world.survivors) {
      if (sv.roomId !== null) claimedInTick.add(sv.roomId);
      if (sv.claimRoomId !== null) claimedInTick.add(sv.claimRoomId);
    }

    let botIdx = 0;
    for (const s of world.survivors) {
      if (s.isPlayer || !s.alive) continue;
      this.updateSurvivorBot(s, botIdx, dt, world as BotExtendedWorldView, dispatch, claimedInTick);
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
    dt: number,
    world: BotExtendedWorldView,
    dispatch: CommandDispatcher,
  ): void {
    const inForestS = isPointInForest(s.x, s.y);
    const inForestT = isPointInForest(tx, ty);

    const steerDirect = (px: number, py: number) => {
      const dx = px - s.x;
      const dy = py - s.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        if (inForestS && mem.stuckT > 0.25) {
          const perpX = -dy / d;
          const perpY = dx / d;
          const vx = dx / d + perpX * 0.65;
          const vy = dy / d + perpY * 0.65;
          const vm = Math.max(0.001, Math.hypot(vx, vy));
          this.applySmoothSteer(s, mem, vx / vm, vy / vm, dt, dispatch);
        } else {
          this.applySmoothSteer(s, mem, dx / d, dy / d, dt, dispatch);
        }
      } else {
        this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
      }
    };

    // Direct steering only when both bot and target occupy the same forest wing (no Mansion walls between them)
    if (inForestS && inForestT && getForestWing(s.x, s.y) === getForestWing(tx, ty)) {
      mem.path = [];
      steerDirect(tx, ty);
      return;
    }

    if (mem.path.length === 0 || mem.repathT <= 0) {
      mem.path = this.nav.findPath(s.x, s.y, tx, ty, world.rooms, s, false);
      mem.repathT = 0.65;
    }
    if (mem.path.length > 0) {
      const wp = mem.path[0];
      const dx = wp.x - s.x;
      const dy = wp.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d < 14) {
        mem.path.shift();
      } else {
        this.applySmoothSteer(s, mem, dx / d, dy / d, dt, dispatch);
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

    // 3. Locate an unbroken Wooden or Silver Forest Crate, fanning bots naturally across North, West & East wings
    const preferredWings: readonly ForestWing[] = ['north', 'west', 'east'];
    const preferredWing = preferredWings[botIdx % preferredWings.length];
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
        const wingBonus = getForestWing(fc.x, fc.y) === preferredWing ? -155 : 0;
        // Spread bots across different crates using botIdx offset
        const spreadBias = ((fc.id + botIdx) % 3) * 18;
        const dist = Math.hypot(fc.x - s.x, fc.y - s.y);
        const score = dist + silverPenalty + zonePenalty + spreadBias + wingBonus;
        if (score < bestScore) {
          bestScore = score;
          bestCrate = fc;
        }
      }
      if (bestCrate) {
        return { kind: 'crate', crate: bestCrate };
      }
    }

    // Fallback to unopened supply crate anywhere in the forest (preferring bot's wing)
    let fallbackCrate: { x: number; y: number } | null = null;
    let fallbackScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < world.lootCrates.length; i++) {
      const lc = world.lootCrates[i];
      if (!lc.opened) {
        const sc =
          Math.hypot(lc.x - s.x, lc.y - s.y) +
          (getForestWing(lc.x, lc.y) === preferredWing ? -140 : 0);
        if (sc < fallbackScore) {
          fallbackScore = sc;
          fallbackCrate = { x: lc.x, y: lc.y };
        }
      }
    }
    if (fallbackCrate) {
      return { kind: 'pickup', x: fallbackCrate.x, y: fallbackCrate.y };
    }
    return null;
  }

  private updateSurvivorBot(
    s: Survivor,
    botIdx: number,
    dt: number,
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

    const mem = this.getSurvivorMemory(s, botIdx);
    mem.repathT = Math.max(0, mem.repathT - dt);
    mem.threatReactT = Math.max(0, mem.threatReactT - dt);
    mem.fleeReactT = Math.max(0, mem.fleeReactT - dt);
    mem.targetSwitchT = Math.max(0, mem.targetSwitchT - dt);
    mem.lootPauseT = Math.max(0, mem.lootPauseT - dt);
    mem.crateAimDelayT = Math.max(0, mem.crateAimDelayT - dt);
    mem.moodAlertCdT = Math.max(0, mem.moodAlertCdT - dt);
    mem.glanceCdT = Math.max(0, mem.glanceCdT - dt);
    mem.repairReactT = Math.max(0, mem.repairReactT - dt);
    mem.weaveT += dt;

    // Individual staggered decision clock (prevents synchronized lockstep upgrades/actions)
    mem.econThinkT -= dt;
    const econTick = mem.econThinkT <= 0;
    if (econTick) {
      mem.econThinkT = mem.econInterval * (0.85 + this.rng() * 0.3);
    }

    mem.stuckT += dt;
    if (mem.stuckT >= 0.45) {
      if (Math.hypot(s.x - mem.lastX, s.y - mem.lastY) < 4) {
        mem.path = [];
      }
      mem.lastX = s.x;
      mem.lastY = s.y;
      mem.stuckT = 0;
    }

    const insideOwnRoom = this.isBotInsideRoom(s, r);
    const m = world.monster;
    const monsterAlive = Boolean(m && m.hp > 0);
    const distToMonster =
      monsterAlive && m ? Math.hypot(m.x - s.x, m.y - s.y) : Number.POSITIVE_INFINITY;
    const distMonsterToDoor =
      monsterAlive && m ? Math.hypot(m.x - r.door.outX, m.y - r.door.outY) : Number.POSITIVE_INFINITY;

    // Personality-calibrated threat perception distances
    const alertDist =
      mem.personality === 'NERVOUS' ? 310 : mem.personality === 'CAUTIOUS' ? 285 : 230;
    const panicDist =
      mem.personality === 'NERVOUS' ? 215 : mem.personality === 'CAUTIOUS' ? 190 : 155;

    const monsterBesiegingOwnDoor =
      world.phase === 'NIGHT' &&
      monsterAlive &&
      m !== null &&
      ((r.side === 'left' ? m.x <= Config.CENTER_X - 18 : m.x >= Config.CENTER_X + 18) &&
        distMonsterToDoor <= 86);
    const doorDamagedRecently =
      world.phase === 'NIGHT' && !r.doorBroken && (r.doorFlash > 0 || r.doorHp < r.doorMaxHp * 0.85);

    // 4-State Emotional FSM: CALM -> ALERT -> PANIC -> COWER
    let nextMood: BotMood = 'CALM';
    if (world.phase !== 'PREP' && monsterAlive) {
      if (insideOwnRoom && !r.doorBroken && (monsterBesiegingOwnDoor || doorDamagedRecently)) {
        nextMood = 'COWER';
      } else if (
        (!insideOwnRoom && (distToMonster <= panicDist || s.hp < s.maxHp * 0.5)) ||
        (r.doorBroken && distToMonster <= 240)
      ) {
        nextMood = 'PANIC';
      } else if (
        (!insideOwnRoom && (distToMonster <= alertDist || (isPointInForest(m!.x, m!.y) && distToMonster < 340))) ||
        (insideOwnRoom && distMonsterToDoor <= 150)
      ) {
        nextMood = 'ALERT';
      }
    }

    if (nextMood !== mem.mood) {
      const escalated =
        (nextMood === 'ALERT' || nextMood === 'PANIC' || nextMood === 'COWER') &&
        mem.mood === 'CALM';
      const spikedToPanic = nextMood === 'PANIC' && mem.mood === 'ALERT';
      const triggerAlert = (escalated || spikedToPanic) && mem.moodAlertCdT <= 0;
      if (triggerAlert) {
        mem.moodAlertCdT = 3.2;
      }
      mem.mood = nextMood;
      dispatch(s.id, { type: 'botMood', mood: nextMood, triggerAlert });
    }

    // Over-the-shoulder nervous glance back at the Monster while fleeing in PANIC / ALERT
    if (
      !insideOwnRoom &&
      monsterAlive &&
      m &&
      (mem.mood === 'PANIC' || mem.mood === 'ALERT') &&
      distToMonster < 320 &&
      mem.glanceCdT <= 0
    ) {
      mem.glanceCdT =
        mem.personality === 'NERVOUS' ? 0.95 + this.rng() * 0.65 : 1.35 + this.rng() * 0.85;
      dispatch(s.id, {
        type: 'botMood',
        mood: mem.mood,
        glanceAngle: Math.atan2(m.y - s.y, m.x - s.x),
        glanceDur: 0.22 + this.rng() * 0.1,
      });
    }

    // Active Threat Shooting with human reaction delay (0.3s-0.75s on new threats / target switches)
    const monsterOnOwnSide =
      monsterAlive &&
      m &&
      (r.side === 'left' ? m.x <= Config.CENTER_X - 18 : m.x >= Config.CENTER_X + 18) &&
      distMonsterToDoor <= 68;
    const monsterThreatNear =
      world.phase !== 'PREP' &&
      monsterAlive &&
      ((!insideOwnRoom && distToMonster <= 215) || (insideOwnRoom && Boolean(monsterOnOwnSide)));

    let nearestZombieId: number | null = null;
    let nearestZombieDist = Infinity;
    for (let zi = 0; zi < world.zombies.length; zi++) {
      const z = world.zombies[zi];
      if (!z.alive || z.hp <= 0) continue;
      if (!insideOwnRoom) {
        const zd = Math.hypot(z.x - s.x, z.y - s.y);
        if (zd <= 195 && zd < nearestZombieDist) {
          nearestZombieDist = zd;
          nearestZombieId = z.id;
        }
      } else if (world.phase !== 'PREP') {
        const zdDoor = Math.hypot(z.x - r.door.outX, z.y - r.door.outY);
        if (zdDoor <= 74 && zdDoor < nearestZombieDist) {
          nearestZombieDist = zdDoor;
          nearestZombieId = z.id;
        }
      }
    }

    const activeThreatKey = monsterThreatNear
      ? 'monster'
      : nearestZombieId !== null
        ? `zombie:${nearestZombieId}`
        : null;

    if (activeThreatKey !== mem.activeThreatKey) {
      mem.activeThreatKey = activeThreatKey;
      if (activeThreatKey !== null) {
        mem.threatReactT = this.nextReactionDelay(mem.personality);
      }
    }

    if (
      activeThreatKey !== null &&
      mem.threatReactT <= 0 &&
      s.shootCd <= 0 &&
      s.gunLv > 0
    ) {
      dispatch(s.id, { type: 'fireShotgun' });
    }

    // 2. Determine whether this bot should actively loot the Forest or retreat to its room
    const nightCount = world.nightCount ?? 1;
    const isDesignatedLooter =
      world.phase === 'PREP' || world.phase === 'DAY'
        ? botIdx < 3
        : nightCount <= 1
          ? botIdx < 2
          : botIdx < 2 && s.cash < (mem.personality === 'GREEDY' ? 165 : 125);

    const monsterApproaching =
      world.phase !== 'PREP' &&
      monsterAlive &&
      m !== null &&
      (distToMonster < alertDist || (isPointInForest(m.x, m.y) && distToMonster < 340));
    const lowHp = s.hp < s.maxHp * 0.5;
    const doorUnderAttack =
      world.phase !== 'PREP' && !r.doorBroken && r.doorHp < r.doorMaxHp * 0.82;
    const richEnoughAtNight =
      world.phase === 'NIGHT' &&
      nightCount >= 2 &&
      s.cash >= (mem.personality === 'GREEDY' ? 210 : 155);

    const rawShouldRetreat =
      lowHp || monsterApproaching || doorUnderAttack || richEnoughAtNight;

    // Natural human shock hesitation (0.28s-0.72s) before pivoting and sprinting away
    if (rawShouldRetreat) {
      if (!mem.fleeCommitted && !mem.fleePending) {
        if (insideOwnRoom) {
          mem.fleeCommitted = true;
        } else {
          mem.fleePending = true;
          mem.fleeReactT = this.nextReactionDelay(mem.personality);
        }
      } else if (mem.fleePending && mem.fleeReactT <= 0) {
        mem.fleePending = false;
        mem.fleeCommitted = true;
      }
    } else {
      mem.fleeCommitted = false;
      mem.fleePending = false;
      mem.fleeReactT = 0;
    }

    const shouldRetreatToRoom = rawShouldRetreat && mem.fleeCommitted;

    // Detect when previously targeted crate just broke -> brief natural loot pause
    if (mem.targetCrateId !== null) {
      const prevCrate = world.forestCrates?.find((c) => c.id === mem.targetCrateId);
      if (!prevCrate || prevCrate.broken || prevCrate.hp <= 0) {
        mem.targetCrateId = null;
        mem.crateEngagedId = null;
        mem.lootPauseT = 0.38 + this.rng() * 0.34;
      }
    }

    const objective =
      isDesignatedLooter && !shouldRetreatToRoom
        ? this.findForestObjective(s, botIdx, world)
        : null;

    const objectiveKey = objective
      ? objective.kind === 'crate'
        ? `crate:${objective.crate.id}`
        : `pickup:${Math.round(objective.x / 24)},${Math.round(objective.y / 24)}`
      : null;

    if (objectiveKey !== mem.lastObjectiveKey) {
      if (mem.lastObjectiveKey !== null && objectiveKey !== null && !shouldRetreatToRoom) {
        mem.targetSwitchT = this.nextReactionDelay(mem.personality);
      }
      mem.lastObjectiveKey = objectiveKey;
      mem.targetCrateId = objective && objective.kind === 'crate' ? objective.crate.id : null;
      if (!objective || objective.kind !== 'crate' || objective.crate.id !== mem.crateEngagedId) {
        mem.crateEngagedId = null;
      }
    }

    // Brief natural hesitation while reacting to a threat, switching targets, or looting a broken crate
    const pausingForReaction =
      (!shouldRetreatToRoom && (mem.targetSwitchT > 0 || mem.lootPauseT > 0)) ||
      (rawShouldRetreat && !mem.fleeCommitted && mem.fleeReactT > 0);

    if (pausingForReaction) {
      // During shock hesitation, glance toward the Monster instead of staring blankly ahead
      if (rawShouldRetreat && monsterAlive && m && mem.fleeReactT > 0 && mem.glanceCdT <= 0.4) {
        dispatch(s.id, {
          type: 'botMood',
          mood: mem.mood,
          glanceAngle: Math.atan2(m.y - s.y, m.x - s.x),
          glanceDur: 0.3,
        });
      }
      this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
    } else if (
      !insideOwnRoom &&
      shouldRetreatToRoom &&
      monsterAlive &&
      m &&
      s.gunLv > 0 &&
      distToMonster < 165 &&
      isPointInForest(s.x, s.y)
    ) {
      // Nervous open-woods backpedal/weave away from closing Monster instead of robotic straight line
      const awayX = s.x - m.x;
      const awayY = s.y - m.y;
      const d = Math.max(1, Math.hypot(awayX, awayY));
      const nx = awayX / d;
      const ny = awayY / d;
      const sway = Math.sin(mem.weaveT * 4.8 + mem.weaveSeed) * 0.32;
      const vx = nx - ny * sway;
      const vy = ny + nx * sway;
      const vm = Math.max(0.001, Math.hypot(vx, vy));
      this.applySmoothSteer(s, mem, vx / vm, vy / vm, dt, dispatch);
    } else if (objective) {
      if (s.isHunting) {
        dispatch(s.id, { type: 'toggleHunt' });
      }
      if (objective.kind === 'pickup') {
        this.steerSurvivorToPoint(s, mem, objective.x, objective.y, dt, world, dispatch);
      } else {
        const fc = objective.crate;
        const dCrate = Math.hypot(fc.x - s.x, fc.y - s.y);
        if (!isPointInForest(s.x, s.y) || dCrate > 115) {
          const gate = getNearestForestGate(fc.x, fc.y);
          const toGateDx = gate.outsideX - fc.x;
          const toGateDy = gate.outsideY - fc.y;
          const toGateD = Math.max(1, Math.hypot(toGateDx, toGateDy));
          const standX = fc.x + (toGateDx / toGateD) * 64;
          const standY = fc.y + (toGateDy / toGateD) * 64;
          this.steerSurvivorToPoint(s, mem, standX, standY, dt, world, dispatch);
        } else {
          if (mem.crateEngagedId !== fc.id) {
            mem.crateEngagedId = fc.id;
            mem.crateAimDelayT = 0.38 + this.rng() * 0.34;
          }
          if (dCrate < 44) {
            const dx = s.x - fc.x;
            const dy = s.y - fc.y;
            const d = Math.max(1, Math.hypot(dx, dy));
            this.applySmoothSteer(s, mem, dx / d, dy / d, dt, dispatch);
          } else {
            this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
          }
          if (mem.crateAimDelayT <= 0 && s.shootCd <= 0) {
            dispatch(s.id, { type: 'fireShotgun' });
            if (this.rng() < 0.32) {
              mem.crateAimDelayT = 0.24 + this.rng() * 0.26;
            }
          }
        }
      }
    } else if (!insideOwnRoom) {
      // Return to claimed room smoothly via the nearest Forest Gate (North, West, or East)
      if (isPointInForest(s.x, s.y)) {
        const gate = getNearestForestGate(s.x, s.y);
        const weave =
          mem.mood === 'PANIC' ? Math.sin(mem.weaveT * 5.2 + mem.weaveSeed) * 14 : 0;
        const tx = gate.id === 'north' ? gate.insideX + weave : gate.insideX;
        const ty = gate.id === 'north' ? gate.insideY : gate.insideY + weave;
        this.steerSurvivorToPoint(s, mem, tx, ty, dt, world, dispatch);
      } else if (s.path.length === 0) {
        mem.steerX = 0;
        mem.steerY = 0;
        dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
      }
    } else if (mem.mood === 'COWER' && !r.doorBroken) {
      // Cowering inside besieged room: step nervously back toward bed and glance shakily at door
      const backX = r.bed.x;
      const backY = r.bed.y;
      if (Math.hypot(s.x - backX, s.y - backY) > 20) {
        this.steerSurvivorToPoint(s, mem, backX, backY, dt, world, dispatch);
      } else {
        this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
        if (mem.glanceCdT <= 0) {
          mem.glanceCdT = 0.55 + this.rng() * 0.45;
          dispatch(s.id, {
            type: 'botMood',
            mood: 'COWER',
            glanceAngle: Math.atan2(r.door.y - s.y, r.door.x - s.x) + (this.rng() - 0.5) * 0.24,
            glanceDur: 0.45,
          });
        }
      }
    } else if (Math.hypot(s.x - r.bed.x, s.y - r.bed.y) > 22 && s.path.length === 0) {
      mem.steerX = 0;
      mem.steerY = 0;
      dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
    } else if (s.vx !== 0 || s.vy !== 0) {
      this.applySmoothSteer(s, mem, 0, 0, dt, dispatch);
    }

    // Human reaction latency for emergency repair when door takes damage
    const repairThreshold = mem.personality === 'NERVOUS' ? 0.88 : 0.78;
    const needsEmergencyRepair =
      insideOwnRoom &&
      !r.doorBroken &&
      r.doorHp < r.doorMaxHp * repairThreshold &&
      r.repairCd <= 0 &&
      r.repairActiveT <= 0;
    if (needsEmergencyRepair) {
      if (!mem.repairPending) {
        mem.repairPending = true;
        mem.repairReactT = 0.35 + this.rng() * 0.4;
      } else if (mem.repairReactT <= 0) {
        mem.repairPending = false;
        dispatch(s.id, { type: 'emergencyRepair' });
      }
    } else {
      mem.repairPending = false;
    }

    if (!econTick) return;

    // 3. Staggered Personality-Driven Economy, Door Repairs & Room/Turret/Bed Upgrades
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

    // Personality bias: Cautious/Nervous prioritize door & defense earlier; Greedy pushes bed/printers
    if (mem.personality === 'CAUTIOUS' && r.doorLv < 1 && s.cash >= nextDoorCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'door' });
      return;
    }
    if (mem.personality === 'GREEDY' && r.bedLv < 2 && s.cash >= nextBedCost) {
      dispatch(s.id, { type: 'buyOrUpgrade', target: 'bed' });
      return;
    }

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
    const monsterInForest = isPointInForest(m.x, m.y);
    if (this.monsterPath.length > 0 || monsterInForest) {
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
        if (monsterInForest && this.monsterStuckT > 0.25) {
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
      const targetInForest = isPointInForest(tx, ty);
      // Direct steering only when Monster & target share the exact same forest wing
      if (monsterInForest && targetInForest && getForestWing(m.x, m.y) === getForestWing(tx, ty)) {
        this.monsterPath = [];
        steerDirect(tx, ty);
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
        if (d < 16) {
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
      if (!s.isPlayer && isPointInForest(s.x, s.y) && d > 420 && (world.nightCount ?? 1) <= 1) continue;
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

    // Acoustic predator instinct: loud Forest Shrine beacons or gunfire during NIGHT draw the Monster!
    if (world.noiseRipples && world.noiseRipples.length > 0) {
      let loudest: { x: number; y: number; loudness: number } | null = null;
      for (let i = 0; i < world.noiseRipples.length; i++) {
        const rp = world.noiseRipples[i];
        if (rp.loudness >= 260 && Math.hypot(rp.x - m.x, rp.y - m.y) <= 680) {
          if (!loudest || rp.loudness > loudest.loudness) {
            loudest = rp;
          }
        }
      }
      if (loudest && this.monsterRoomId === null) {
        if (slow) this.monsterPath = [];
        follow(loudest.x, loudest.y);
        return;
      }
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
        const doorDx = Math.max(0, Math.abs(m.x - r.door.x) - Config.TILE * 0.5);
        const doorDy = Math.max(0, Math.abs(m.y - r.door.y) - Config.TILE);
        const doorBoxDist = Math.hypot(doorDx, doorDy);
        if (doorBoxDist > m.radius + 32) {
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
