import {
  getMonsterLevelProgress,
  isRaceAbilityUnlocked,
  monsterProgressionService,
} from './monsterProgression';
import {
  DEFAULT_MONSTER_RACE_ID,
  MANA_CONFIG,
  MONSTER_RACES,
  getMonsterRaceById,
  getRaceAbilityBySlot,
  type MonsterRaceAbilityDefinition,
  type MonsterRaceAbilityId,
  type MonsterRaceDefinition,
  type MonsterRaceId,
} from './monsterRaces';
import type { Monster, Room, Survivor } from '../game/types';

export interface MonsterRaceActionResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly abilityId?: MonsterRaceAbilityId;
  readonly manaSpent?: number;
  readonly manaRemaining?: number;
  readonly cooldownSec?: number;
  readonly teleported?: boolean;
}

export interface MonsterRaceEngineCallbacks {
  moveMonsterWithCollision: (dx: number, dy: number) => void;
  moveActorWithCollision: (
    actor: { id: string | number; x: number; y: number; radius: number },
    dx: number,
    dy: number,
  ) => void;
  onDoorDamaged: (room: Room, dmg: number, sourceLabel: string) => void;
  onGrantMonsterXp: (xp: number) => void;
  onGrantSurvivorCash: (survivorId: string, cash: number, label: string) => void;
  getRoomIncomeRate: (room: Room) => number;
  spawnParticles: (x: number, y: number, col: string, count: number, speed: number) => void;
  spawnFloat: (x: number, y: number, text: string, col: string) => void;
  addShockwave: (x: number, y: number, maxR: number, col: string) => void;
  playSound: (sound: 'bang' | 'breach' | 'roar' | 'cash' | 'click', intensity?: number) => void;
  addShake: (amount: number) => void;
  onEventFeed?: (text: string, tone: 'danger' | 'warn' | 'info') => void;
  onBanner?: (text: string, tone: 'prep' | 'night' | 'day' | '') => void;
}

export interface WebTrapEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  placedAt: number;
}

export interface WebPingEntity {
  active: boolean;
  x: number;
  y: number;
  remainingSec: number;
  maxSec: number;
}

export interface ParasiteCocoonEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  roomId: number | null;
  hitsRemaining: number;
  maxHits: number;
  remainingSec: number;
  maxSec: number;
  hitT: number;
  xpDrainAcc: number;
  manaDrainAcc: number;
}

export interface WeaverMimicCrateEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  hitT: number;
}

export interface MiniSpiderEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  speed: number;
  remainingSec: number;
  targetSurvivorId: string | null;
  phase: number;
}

export interface FakeEmeraldEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  placedAt: number;
}

export interface SmokeCloudEntity {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  remainingSec: number;
  maxSec: number;
}

export interface DecoyShadowEntity {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  dmg: number;
  speed: number;
  atkCd: number;
  remainingSec: number;
  targetRoomId: number | null;
  hitT: number;
  facing: number;
}

export interface DoorBleedState {
  roomId: number;
  remainingSec: number;
  dps: number;
  tickAcc: number;
}

export interface SurvivorRaceDebuff {
  survivorId: string;
  rootTimer: number;
  slowTimer: number;
  slowPct: number;
}

const WEB_TRAP_POOL_SIZE = 3;
const WEB_PING_POOL_SIZE = 4;
const COCOON_POOL_SIZE = 2;
const MIMIC_CRATE_POOL_SIZE = 2;
const MINI_SPIDER_POOL_SIZE = 6;
const FAKE_EMERALD_POOL_SIZE = 4;
const SMOKE_CLOUD_POOL_SIZE = 4;
const DOOR_BLEED_POOL_SIZE = 4;
const SURVIVOR_DEBUFF_POOL_SIZE = 8;

function segmentIntersectsCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 0.0001) {
    const dx = cx - ax;
    const dy = cy - ay;
    return dx * dx + dy * dy <= r * r;
  }
  let t = ((cx - ax) * abx + (cy - ay) * aby) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = ax + abx * t;
  const py = ay + aby * t;
  const dx = cx - px;
  const dy = cy - py;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Monster Race Engine:
 * - Mana management (max 100, +3/s regen, +4 door hit, +15 survivor hit, +25 demon kill)
 * - Cooldowns & Monster Menu Level unlock checks
 * - All 9 race abilities across Blood Weaver, Blood Lycan, and The Doppelganger
 * - Pre-allocated entity pools & zero-allocation update/render loops for 60 FPS mobile play
 */
export class MonsterRaceEngine {
  raceId: MonsterRaceId = DEFAULT_MONSTER_RACE_ID;
  monsterMenuLevel = 1;

  mana: number = MANA_CONFIG.maxMana;
  readonly maxMana: number = MANA_CONFIG.maxMana;

  // Blood Lycan active timers
  hunterLeapTimer = 0;
  eclipseHowlTimer = 0;
  feralFuryTimer = 0;

  // The Doppelganger state
  falseSkinTimer = 0;
  falseSkinStrikeReady = false;
  disguisedAsSurvivorId: string | null = null;
  disguisedSurvivorName = '';
  disguisedSurvivorColor = '#38bdf8';

  emeraldTeleportWindowTimer = 0;
  emeraldTeleportTargetId: string | null = null;
  emeraldTeleportTargetX = 0;
  emeraldTeleportTargetY = 0;

  invisibilityTimer = 0;

  // Exposed readonly pools for HUD/renderer inspection
  readonly webTraps: readonly WebTrapEntity[];
  readonly webPings: readonly WebPingEntity[];
  readonly cocoons: readonly ParasiteCocoonEntity[];
  readonly mimicCrates: readonly WeaverMimicCrateEntity[];
  readonly miniSpiders: readonly MiniSpiderEntity[];
  readonly fakeEmeralds: readonly FakeEmeraldEntity[];
  readonly smokeClouds: readonly SmokeCloudEntity[];
  readonly decoyShadow: DecoyShadowEntity;

  private readonly _webTraps: WebTrapEntity[];
  private readonly _webPings: WebPingEntity[];
  private readonly _cocoons: ParasiteCocoonEntity[];
  private readonly _mimicCrates: WeaverMimicCrateEntity[];
  private readonly _miniSpiders: MiniSpiderEntity[];
  private readonly _fakeEmeralds: FakeEmeraldEntity[];
  private readonly _smokeClouds: SmokeCloudEntity[];
  private readonly _doorBleeds: DoorBleedState[];
  private readonly _survivorDebuffs: SurvivorRaceDebuff[];
  private readonly cooldowns: [number, number, number] = [0, 0, 0];
  private clockSec = 0;
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;

    this._webTraps = new Array<WebTrapEntity>(WEB_TRAP_POOL_SIZE);
    for (let i = 0; i < WEB_TRAP_POOL_SIZE; i++) {
      this._webTraps[i] = { id: i + 1, active: false, x: 0, y: 0, radius: 26, placedAt: 0 };
    }
    this.webTraps = this._webTraps;

    this._webPings = new Array<WebPingEntity>(WEB_PING_POOL_SIZE);
    for (let i = 0; i < WEB_PING_POOL_SIZE; i++) {
      this._webPings[i] = { active: false, x: 0, y: 0, remainingSec: 0, maxSec: 3 };
    }
    this.webPings = this._webPings;

    this._cocoons = new Array<ParasiteCocoonEntity>(COCOON_POOL_SIZE);
    for (let i = 0; i < COCOON_POOL_SIZE; i++) {
      this._cocoons[i] = {
        id: i + 1,
        active: false,
        x: 0,
        y: 0,
        radius: 17,
        roomId: null,
        hitsRemaining: 3,
        maxHits: 3,
        remainingSec: 0,
        maxSec: 18,
        hitT: 0,
        xpDrainAcc: 0,
        manaDrainAcc: 0,
      };
    }
    this.cocoons = this._cocoons;

    this._mimicCrates = new Array<WeaverMimicCrateEntity>(MIMIC_CRATE_POOL_SIZE);
    for (let i = 0; i < MIMIC_CRATE_POOL_SIZE; i++) {
      this._mimicCrates[i] = { id: i + 1, active: false, x: 0, y: 0, radius: 18, hitT: 0 };
    }
    this.mimicCrates = this._mimicCrates;

    this._miniSpiders = new Array<MiniSpiderEntity>(MINI_SPIDER_POOL_SIZE);
    for (let i = 0; i < MINI_SPIDER_POOL_SIZE; i++) {
      this._miniSpiders[i] = {
        id: i + 1,
        active: false,
        x: 0,
        y: 0,
        radius: 8,
        speed: 122,
        remainingSec: 0,
        targetSurvivorId: null,
        phase: i * 1.1,
      };
    }
    this.miniSpiders = this._miniSpiders;

    this._fakeEmeralds = new Array<FakeEmeraldEntity>(FAKE_EMERALD_POOL_SIZE);
    for (let i = 0; i < FAKE_EMERALD_POOL_SIZE; i++) {
      this._fakeEmeralds[i] = { id: i + 1, active: false, x: 0, y: 0, radius: 14, placedAt: 0 };
    }
    this.fakeEmeralds = this._fakeEmeralds;

    this._smokeClouds = new Array<SmokeCloudEntity>(SMOKE_CLOUD_POOL_SIZE);
    for (let i = 0; i < SMOKE_CLOUD_POOL_SIZE; i++) {
      this._smokeClouds[i] = { active: false, x: 0, y: 0, radius: 44, remainingSec: 0, maxSec: 3 };
    }
    this.smokeClouds = this._smokeClouds;

    this.decoyShadow = {
      id: 9001,
      active: false,
      x: 0,
      y: 0,
      radius: 16,
      hp: 260,
      maxHp: 260,
      dmg: 22,
      speed: 114,
      atkCd: 0,
      remainingSec: 0,
      targetRoomId: null,
      hitT: 0,
      facing: 1,
    };

    this._doorBleeds = new Array<DoorBleedState>(DOOR_BLEED_POOL_SIZE);
    for (let i = 0; i < DOOR_BLEED_POOL_SIZE; i++) {
      this._doorBleeds[i] = { roomId: i, remainingSec: 0, dps: 0, tickAcc: 0 };
    }

    this._survivorDebuffs = new Array<SurvivorRaceDebuff>(SURVIVOR_DEBUFF_POOL_SIZE);
    for (let i = 0; i < SURVIVOR_DEBUFF_POOL_SIZE; i++) {
      this._survivorDebuffs[i] = { survivorId: '', rootTimer: 0, slowTimer: 0, slowPct: 0 };
    }
  }

  setRng(rng: () => number): void {
    this.rng = rng;
  }

  getRaceDefinition(): MonsterRaceDefinition {
    return getMonsterRaceById(this.raceId);
  }

  /**
   * Resets match state, loads persisted `selectedRaceId` and Monster Menu Level from progression.
   */
  resetForMatch(overrideRaceId?: MonsterRaceId, overrideMenuLevel?: number): void {
    const state = monsterProgressionService.getState();
    const progress = getMonsterLevelProgress(state.nightmareXp);

    this.raceId = overrideRaceId ?? state.selectedRaceId ?? DEFAULT_MONSTER_RACE_ID;
    this.monsterMenuLevel =
      typeof overrideMenuLevel === 'number' && Number.isFinite(overrideMenuLevel)
        ? Math.max(1, Math.min(10, Math.floor(overrideMenuLevel)))
        : progress.level;

    this.mana = MANA_CONFIG.maxMana;
    this.cooldowns[0] = 0;
    this.cooldowns[1] = 0;
    this.cooldowns[2] = 0;
    this.clockSec = 0;

    this.hunterLeapTimer = 0;
    this.eclipseHowlTimer = 0;
    this.feralFuryTimer = 0;

    this.falseSkinTimer = 0;
    this.falseSkinStrikeReady = false;
    this.disguisedAsSurvivorId = null;
    this.disguisedSurvivorName = '';
    this.disguisedSurvivorColor = '#38bdf8';

    this.emeraldTeleportWindowTimer = 0;
    this.emeraldTeleportTargetId = null;
    this.emeraldTeleportTargetX = 0;
    this.emeraldTeleportTargetY = 0;
    this.invisibilityTimer = 0;

    for (let i = 0; i < this._webTraps.length; i++) this._webTraps[i].active = false;
    for (let i = 0; i < this._webPings.length; i++) this._webPings[i].active = false;
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      c.active = false;
      c.roomId = null;
      c.remainingSec = 0;
      c.hitT = 0;
      c.xpDrainAcc = 0;
      c.manaDrainAcc = 0;
    }
    for (let i = 0; i < this._mimicCrates.length; i++) {
      this._mimicCrates[i].active = false;
      this._mimicCrates[i].hitT = 0;
    }
    for (let i = 0; i < this._miniSpiders.length; i++) {
      this._miniSpiders[i].active = false;
      this._miniSpiders[i].targetSurvivorId = null;
    }
    for (let i = 0; i < this._fakeEmeralds.length; i++) this._fakeEmeralds[i].active = false;
    for (let i = 0; i < this._smokeClouds.length; i++) this._smokeClouds[i].active = false;

    this.decoyShadow.active = false;
    this.decoyShadow.remainingSec = 0;
    this.decoyShadow.targetRoomId = null;
    this.decoyShadow.hitT = 0;

    for (let i = 0; i < this._doorBleeds.length; i++) {
      this._doorBleeds[i].remainingSec = 0;
      this._doorBleeds[i].dps = 0;
      this._doorBleeds[i].tickAcc = 0;
    }
    for (let i = 0; i < this._survivorDebuffs.length; i++) {
      const d = this._survivorDebuffs[i];
      d.survivorId = '';
      d.rootTimer = 0;
      d.slowTimer = 0;
      d.slowPct = 0;
    }
  }

  // ============================================================================
  // Mana Management
  // ============================================================================

  addMana(amount: number): number {
    if (amount <= 0 || !Number.isFinite(amount)) return 0;
    const before = this.mana;
    this.mana = Math.min(this.maxMana, this.mana + amount);
    return this.mana - before;
  }

  spendMana(cost: number): boolean {
    if (cost <= 0) return true;
    if (this.mana + 1e-6 < cost) return false;
    this.mana = Math.max(0, this.mana - cost);
    return true;
  }

  onDoorHit(): void {
    this.addMana(MANA_CONFIG.onDoorHit);
  }

  onSurvivorHit(): void {
    this.addMana(MANA_CONFIG.onSurvivorHit);
  }

  onDemonKill(): void {
    this.addMana(MANA_CONFIG.onDemonKill);
  }

  // ============================================================================
  // Unlock & Cooldown Queries
  // ============================================================================

  isAbilityUnlocked(slotIndex: 0 | 1 | 2): boolean {
    return isRaceAbilityUnlocked(this.raceId, slotIndex, this.monsterMenuLevel);
  }

  getAbilityCooldown(slotIndex: 0 | 1 | 2): number {
    return this.cooldowns[slotIndex];
  }

  getAbilityDefinition(slotIndex: 0 | 1 | 2): MonsterRaceAbilityDefinition {
    return MONSTER_RACES[this.raceId].abilities[slotIndex];
  }

  canActivateAbility(slotIndex: 0 | 1 | 2, isPrepPhase = false): boolean {
    if (isPrepPhase) return false;
    if (!this.isAbilityUnlocked(slotIndex)) return false;
    // Allow free recast of Emerald Bait while teleport window is open
    if (
      this.raceId === 'doppelganger' &&
      slotIndex === 1 &&
      this.emeraldTeleportWindowTimer > 0 &&
      this.emeraldTeleportTargetId !== null
    ) {
      return true;
    }
    const def = this.getAbilityDefinition(slotIndex);
    return this.cooldowns[slotIndex] <= 0 && this.mana + 1e-6 >= def.manaCost;
  }

  // ============================================================================
  // Combat & Status Modifiers
  // ============================================================================

  /** Global darkness timer applied by Blood Lycan's `eclipse_howl`. */
  get eclipseBlackoutTimer(): number {
    return this.eclipseHowlTimer;
  }

  /** Speed multiplier from `hunter_leap` (2.5x) and `eclipse_howl` (+20%). */
  getMoveSpeedMultiplier(): number {
    let mult = 1;
    if (this.eclipseHowlTimer > 0) {
      const bonus = Number(MONSTER_RACES.blood_lycan.abilities[1].params.speedBonusPct) || 20;
      mult *= 1 + bonus / 100;
    }
    if (this.hunterLeapTimer > 0) {
      const burst = Number(MONSTER_RACES.blood_lycan.abilities[0].params.burstSpeedMult) || 2.5;
      mult *= burst;
    }
    return mult;
  }

  /** Attack cooldown multiplier from `feral_fury` (+50% attack speed -> 1 / 1.5). */
  getAttackCooldownMultiplier(): number {
    if (this.feralFuryTimer <= 0) return 1;
    const bonus = Number(MONSTER_RACES.blood_lycan.abilities[2].params.attackSpeedBonusPct) || 50;
    return 1 / (1 + bonus / 100);
  }

  /** Knockback immunity during Blood Lycan's `feral_fury`. */
  isKnockbackImmune(): boolean {
    return this.feralFuryTimer > 0;
  }

  /** True while Doppelganger is invisible via `decoy_shadow` (turrets ignore real monster). */
  isMonsterInvisible(): boolean {
    return this.invisibilityTimer > 0;
  }

  /** True while Doppelganger wears `false_skin`. */
  isMonsterDisguised(): boolean {
    return this.falseSkinTimer > 0 && this.disguisedAsSurvivorId !== null;
  }

  /**
   * Consumes `false_skin` on the monster's first strike, returning `1.8`x damage multiplier
   * and breaking disguise. Returns `1` when not disguised.
   */
  consumeFalseSkinStrikeMultiplier(
    monster: Monster | null,
    callbacks?: MonsterRaceEngineCallbacks,
  ): number {
    if (!this.falseSkinStrikeReady || this.falseSkinTimer <= 0) return 1;
    const mult = Number(MONSTER_RACES.doppelganger.abilities[0].params.firstStrikeMult) || 1.8;
    this.breakFalseSkin(monster, callbacks, true);
    return mult;
  }

  /** Called whenever the Monster takes damage; breaks `false_skin` disguise without ambush bonus. */
  onMonsterDamaged(monster: Monster | null, callbacks?: MonsterRaceEngineCallbacks): void {
    if (this.falseSkinTimer > 0) {
      this.breakFalseSkin(monster, callbacks, false);
    }
  }

  private breakFalseSkin(
    monster: Monster | null,
    callbacks: MonsterRaceEngineCallbacks | undefined,
    fromStrike: boolean,
  ): void {
    this.falseSkinTimer = 0;
    this.falseSkinStrikeReady = false;
    this.disguisedAsSurvivorId = null;
    if (monster && callbacks) {
      callbacks.spawnParticles(monster.x, monster.y - 10, '#a855f7', 10, 95);
      callbacks.spawnFloat(
        monster.x,
        monster.y - 38,
        fromStrike ? 'AMBUSH 1.8X!' : 'DISGUISE BROKEN!',
        fromStrike ? '#f43f5e' : '#c084fc',
      );
    }
  }

  /** Called when Monster melee-hits a room door; applies Blood Lycan's 4s door bleed during Feral Fury. */
  onMonsterDoorHit(room: Room, strikeDmg: number): void {
    this.onDoorHit();
    if (this.feralFuryTimer <= 0 || room.doorBroken) return;
    const params = MONSTER_RACES.blood_lycan.abilities[2].params;
    const dur = Number(params.doorBleedDurationSec) || 4.0;
    const dpsPct = (Number(params.doorBleedDpsPctOfHit) || 30) / 100;
    const dps = Math.max(4, Math.round(strikeDmg * dpsPct));

    for (let i = 0; i < this._doorBleeds.length; i++) {
      const slot = this._doorBleeds[i];
      if (slot.roomId === room.id || slot.remainingSec <= 0) {
        slot.roomId = room.id;
        slot.remainingSec = dur;
        slot.dps = Math.max(slot.dps, dps);
        return;
      }
    }
    this._doorBleeds[0].roomId = room.id;
    this._doorBleeds[0].remainingSec = dur;
    this._doorBleeds[0].dps = dps;
  }

  /** Returns survivor speed multiplier (0 if rooted by Invisible Web, 0.65 if slowed by mini-spiders). */
  getSurvivorSpeedMultiplier(survivorId: string): number {
    for (let i = 0; i < this._survivorDebuffs.length; i++) {
      const d = this._survivorDebuffs[i];
      if (d.survivorId !== survivorId) continue;
      if (d.rootTimer > 0) return 0;
      if (d.slowTimer > 0) return Math.max(0.25, 1 - d.slowPct);
      return 1;
    }
    return 1;
  }

  isSurvivorRooted(survivorId: string): boolean {
    for (let i = 0; i < this._survivorDebuffs.length; i++) {
      const d = this._survivorDebuffs[i];
      if (d.survivorId === survivorId && d.rootTimer > 0) return true;
    }
    return false;
  }

  /**
   * Returns room income multiplier when a Blood Weaver Parasite Cocoon is actively draining the room.
   * Drains 35% of nearby room income (returns 0.65).
   */
  getRoomIncomeMultiplier(roomId: number | null): number {
    if (roomId === null) return 1;
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      if (c.active && c.roomId === roomId) {
        const drainPct = Number(MONSTER_RACES.blood_weaver.abilities[1].params.incomeDrainPct) || 35;
        return Math.max(0.1, 1 - drainPct / 100);
      }
    }
    return 1;
  }

  private getOrAllocSurvivorDebuff(survivorId: string): SurvivorRaceDebuff {
    let freeSlot: SurvivorRaceDebuff | null = null;
    for (let i = 0; i < this._survivorDebuffs.length; i++) {
      const d = this._survivorDebuffs[i];
      if (d.survivorId === survivorId) return d;
      if (!freeSlot && (d.survivorId === '' || (d.rootTimer <= 0 && d.slowTimer <= 0))) {
        freeSlot = d;
      }
    }
    const target = freeSlot ?? this._survivorDebuffs[0];
    target.survivorId = survivorId;
    target.rootTimer = 0;
    target.slowTimer = 0;
    target.slowPct = 0;
    return target;
  }

  // ============================================================================
  // Ability Activation (All 9 Race Abilities)
  // ============================================================================

  activateAbility(
    slotOrId: 0 | 1 | 2 | MonsterRaceAbilityId,
    monster: Monster | null,
    survivors: readonly Survivor[],
    rooms: readonly Room[],
    isPrepPhase: boolean,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    if (!monster || monster.hp <= 0) {
      return { ok: false, reason: 'Monster is not active.' };
    }
    if (isPrepPhase) {
      return { ok: false, reason: 'Race abilities unlock when the hunt begins.' };
    }

    let slotIndex: 0 | 1 | 2;
    if (typeof slotOrId === 'number') {
      slotIndex = slotOrId;
    } else {
      const race = MONSTER_RACES[this.raceId];
      let found: 0 | 1 | 2 | null = null;
      for (let i = 0; i < 3; i++) {
        if (race.abilities[i].id === slotOrId) {
          found = i as 0 | 1 | 2;
          break;
        }
      }
      if (found === null) {
        return { ok: false, reason: 'Ability does not belong to the active race.' };
      }
      slotIndex = found;
    }

    const def = getRaceAbilityBySlot(this.raceId, slotIndex);
    if (!def) {
      return { ok: false, reason: 'Invalid ability slot.' };
    }

    if (!this.isAbilityUnlocked(slotIndex)) {
      return {
        ok: false,
        reason: `${def.name} unlocks at Monster Menu Lv.${def.unlockLevel}.`,
      };
    }

    // Doppelganger: pressing Emerald Bait during the 3s teleport window executes the free instant teleport
    if (
      def.id === 'emerald_bait' &&
      this.emeraldTeleportWindowTimer > 0 &&
      this.emeraldTeleportTargetId !== null
    ) {
      return this.triggerEmeraldBaitTeleport(monster, survivors, callbacks);
    }

    if (this.cooldowns[slotIndex] > 0) {
      return {
        ok: false,
        reason: `${def.name} is on cooldown (${Math.ceil(this.cooldowns[slotIndex])}s).`,
        cooldownSec: this.cooldowns[slotIndex],
      };
    }
    if (this.mana + 1e-6 < def.manaCost) {
      return {
        ok: false,
        reason: `Need ${def.manaCost} Mana (${Math.floor(this.mana)}/${this.maxMana}).`,
        manaRemaining: this.mana,
      };
    }

    // Execute race ability
    switch (def.id) {
      case 'invisible_web':
        return this.castInvisibleWeb(def, slotIndex, monster, callbacks);
      case 'parasite_cocoon':
        return this.castParasiteCocoon(def, slotIndex, monster, rooms, callbacks);
      case 'mimic_crate':
        return this.castMimicCrate(def, slotIndex, monster, callbacks);
      case 'hunter_leap':
        return this.castHunterLeap(def, slotIndex, monster, callbacks);
      case 'eclipse_howl':
        return this.castEclipseHowl(def, slotIndex, monster, callbacks);
      case 'feral_fury':
        return this.castFeralFury(def, slotIndex, monster, callbacks);
      case 'false_skin':
        return this.castFalseSkin(def, slotIndex, monster, survivors, callbacks);
      case 'emerald_bait':
        return this.castEmeraldBait(def, slotIndex, monster, callbacks);
      case 'decoy_shadow':
        return this.castDecoyShadow(def, slotIndex, monster, rooms, callbacks);
    }
  }

  private commitCostAndCooldown(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
  ): void {
    this.spendMana(def.manaCost);
    this.cooldowns[slotIndex] = def.cooldownSec;
  }

  // --- Blood Weaver ---

  private castInvisibleWeb(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const radius = Number(def.params.triggerRadiusPx) || 26;

    // Pick first inactive slot or replace oldest active web (max 3)
    let chosen = this._webTraps[0];
    let oldestTime = Infinity;
    for (let i = 0; i < this._webTraps.length; i++) {
      const w = this._webTraps[i];
      if (!w.active) {
        chosen = w;
        break;
      }
      if (w.placedAt < oldestTime) {
        oldestTime = w.placedAt;
        chosen = w;
      }
    }
    chosen.active = true;
    chosen.x = monster.x;
    chosen.y = monster.y;
    chosen.radius = radius;
    chosen.placedAt = this.clockSec;

    callbacks.playSound('click', 0.8);
    callbacks.spawnParticles(monster.x, monster.y, '#fda4af', 6, 55);
    callbacks.spawnFloat(monster.x, monster.y - 30, 'WEB TRAP SET', '#fda4af');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  private castParasiteCocoon(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    rooms: readonly Room[],
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    const drainRadius = Number(def.params.drainRadiusPx) || 220;
    const nearestRoom = this.findNearestRoom(monster.x, monster.y, rooms, drainRadius);

    this.commitCostAndCooldown(def, slotIndex);
    const dur = Number(def.params.durationSec) || 18;
    const hits = Number(def.params.hitsToBreak) || 3;

    // Pick inactive slot or overwrite oldest/shortest remaining
    let slot = this._cocoons[0];
    let lowestRem = Infinity;
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      if (!c.active) {
        slot = c;
        break;
      }
      if (c.remainingSec < lowestRem) {
        lowestRem = c.remainingSec;
        slot = c;
      }
    }

    slot.active = true;
    slot.x = nearestRoom ? nearestRoom.door.outX : monster.x;
    slot.y = nearestRoom ? nearestRoom.door.outY - 14 : monster.y;
    slot.roomId = nearestRoom ? nearestRoom.id : null;
    slot.hitsRemaining = hits;
    slot.maxHits = hits;
    slot.remainingSec = dur;
    slot.maxSec = dur;
    slot.hitT = 0;
    slot.xpDrainAcc = 0;
    slot.manaDrainAcc = 0;

    callbacks.playSound('roar', 0.7);
    callbacks.addShockwave(slot.x, slot.y, 95, '#e11d48');
    callbacks.spawnParticles(slot.x, slot.y, '#fb7185', 10, 85);
    callbacks.spawnFloat(slot.x, slot.y - 34, 'PARASITE COCOON (18s)!', '#fb7185');
    callbacks.onEventFeed?.(
      nearestRoom
        ? `Blood Weaver latched a Parasite Cocoon near Room #${nearestRoom.id + 1} (draining 35% income)!`
        : 'Blood Weaver planted a Parasite Cocoon!',
      'danger',
    );
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  private castMimicCrate(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);

    let slot = this._mimicCrates[0];
    for (let i = 0; i < this._mimicCrates.length; i++) {
      if (!this._mimicCrates[i].active) {
        slot = this._mimicCrates[i];
        break;
      }
    }
    slot.active = true;
    slot.x = monster.x;
    slot.y = monster.y;
    slot.hitT = 0;

    callbacks.playSound('click', 0.9);
    callbacks.spawnParticles(monster.x, monster.y, '#cbd5e1', 8, 70);
    callbacks.spawnFloat(monster.x, monster.y - 32, 'CURSED SILVER CRATE SET', '#e2e8f0');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  // --- Blood Lycan ---

  private castHunterLeap(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const dashDist = Number(def.params.dashDistancePx) || 165;
    const dur = Number(def.params.burstDurationSec) || 0.26;
    this.hunterLeapTimer = dur;

    const mag = Math.hypot(monster.vx, monster.vy);
    const dirX = mag > 0.05 ? monster.vx / mag : monster.facing;
    const dirY = mag > 0.05 ? monster.vy / mag : 0;
    callbacks.moveMonsterWithCollision(dirX * dashDist * 0.65, dirY * dashDist * 0.65);

    monster.afterimages.push({
      x: monster.x,
      y: monster.y,
      facing: monster.facing,
      a: 0.78,
    });
    callbacks.playSound('roar', 0.75);
    callbacks.addShake(4.5);
    callbacks.spawnParticles(monster.x, monster.y, '#fb923c', 10, 120);
    callbacks.spawnFloat(monster.x, monster.y - 34, 'HUNTER LEAP!', '#fb923c');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  private castEclipseHowl(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const dur = Number(def.params.durationSec) || 6.0;
    this.eclipseHowlTimer = dur;
    monster.blackoutT = Math.max(monster.blackoutT, dur);
    monster.roarT = Math.max(monster.roarT, 0.5);

    callbacks.playSound('roar', 1.0);
    callbacks.addShake(8.0);
    callbacks.addShockwave(monster.x, monster.y, 240, '#c084fc');
    callbacks.spawnParticles(monster.x, monster.y, '#c084fc', 14, 115);
    callbacks.spawnFloat(monster.x, monster.y - 38, 'ECLIPSE HOWL (6s)!', '#c084fc');
    callbacks.onBanner?.('ECLIPSE HOWL — DARKNESS DESCENDS!', 'night');
    callbacks.onEventFeed?.(
      `${monster.name} unleashed ECLIPSE HOWL (6s darkness & +20% speed)!`,
      'danger',
    );
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  private castFeralFury(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const dur = Number(def.params.durationSec) || 5.0;
    this.feralFuryTimer = dur;
    monster.roarT = Math.max(monster.roarT, 0.45);

    callbacks.playSound('roar', 0.95);
    callbacks.addShake(7.5);
    callbacks.addShockwave(monster.x, monster.y, 130, '#ef4444');
    callbacks.spawnParticles(monster.x, monster.y - 8, '#ef4444', 14, 115);
    callbacks.spawnFloat(monster.x, monster.y - 38, 'FERAL FURY (5s)!', '#ef4444');
    callbacks.onEventFeed?.(
      `${monster.name} triggered FERAL FURY (+50% ASPD, Unstoppable, Door Bleed)!`,
      'danger',
    );
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  // --- The Doppelganger ---

  private castFalseSkin(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    survivors: readonly Survivor[],
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    // Pick a living survivor to mimic
    let aliveCount = 0;
    for (let i = 0; i < survivors.length; i++) {
      if (survivors[i].alive) aliveCount++;
    }
    if (aliveCount === 0) {
      return { ok: false, reason: 'No living survivor to mimic.' };
    }
    let pickIndex = Math.floor(this.rng() * aliveCount);
    let picked: Survivor | null = null;
    for (let i = 0; i < survivors.length; i++) {
      if (!survivors[i].alive) continue;
      if (pickIndex <= 0) {
        picked = survivors[i];
        break;
      }
      pickIndex--;
    }
    if (!picked) {
      return { ok: false, reason: 'No living survivor to mimic.' };
    }

    this.commitCostAndCooldown(def, slotIndex);
    const dur = Number(def.params.durationSec) || 12.0;
    this.falseSkinTimer = dur;
    this.falseSkinStrikeReady = true;
    this.disguisedAsSurvivorId = picked.id;
    this.disguisedSurvivorName = picked.name;
    this.disguisedSurvivorColor = picked.color;

    callbacks.playSound('click', 0.9);
    callbacks.spawnParticles(monster.x, monster.y - 10, '#d8b4fe', 12, 90);
    callbacks.spawnFloat(monster.x, monster.y - 36, `DISGUISED: ${picked.name}`, '#d8b4fe');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  private castEmeraldBait(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const count = Number(def.params.baitCount) || 2;

    for (let n = 0; n < count; n++) {
      let chosen = this._fakeEmeralds[0];
      let oldest = Infinity;
      for (let i = 0; i < this._fakeEmeralds.length; i++) {
        const e = this._fakeEmeralds[i];
        if (!e.active) {
          chosen = e;
          break;
        }
        if (e.placedAt < oldest) {
          oldest = e.placedAt;
          chosen = e;
        }
      }
      const offsetSign = n === 0 ? -1 : 1;
      chosen.active = true;
      chosen.x = monster.x + offsetSign * 22;
      chosen.y = monster.y + (n === 0 ? -6 : 6);
      chosen.placedAt = this.clockSec + n * 0.001;
    }

    callbacks.playSound('cash', 0.75);
    callbacks.spawnParticles(monster.x, monster.y, '#34d399', 10, 75);
    callbacks.spawnFloat(monster.x, monster.y - 32, 'EMERALD BAIT x2', '#34d399');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  /**
   * Executes the Doppelganger's instant teleport to the stunned Emerald Bait victim
   * during the 3s trigger window.
   */
  triggerEmeraldBaitTeleport(
    monster: Monster | null,
    survivors: readonly Survivor[],
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    if (!monster || monster.hp <= 0) {
      return { ok: false, reason: 'Monster is not active.' };
    }
    if (this.emeraldTeleportWindowTimer <= 0 || !this.emeraldTeleportTargetId) {
      return { ok: false, reason: 'No active Emerald Bait teleport window.' };
    }

    let tx = this.emeraldTeleportTargetX;
    let ty = this.emeraldTeleportTargetY;
    for (let i = 0; i < survivors.length; i++) {
      const s = survivors[i];
      if (s.id === this.emeraldTeleportTargetId && s.alive) {
        tx = s.x;
        ty = s.y;
        break;
      }
    }

    callbacks.spawnParticles(monster.x, monster.y, '#a855f7', 10, 95);
    monster.x = tx;
    monster.y = ty;
    this.emeraldTeleportWindowTimer = 0;
    this.emeraldTeleportTargetId = null;

    callbacks.playSound('roar', 0.9);
    callbacks.addShake(6.5);
    callbacks.addShockwave(tx, ty, 95, '#34d399');
    callbacks.spawnParticles(tx, ty, '#34d399', 14, 110);
    callbacks.spawnFloat(tx, ty - 38, 'AMBUSH TELEPORT!', '#34d399');
    return {
      ok: true,
      abilityId: 'emerald_bait',
      manaSpent: 0,
      manaRemaining: this.mana,
      teleported: true,
    };
  }

  private castDecoyShadow(
    def: MonsterRaceAbilityDefinition,
    slotIndex: 0 | 1 | 2,
    monster: Monster,
    rooms: readonly Room[],
    callbacks: MonsterRaceEngineCallbacks,
  ): MonsterRaceActionResult {
    this.commitCostAndCooldown(def, slotIndex);
    const dur = Number(def.params.durationSec) || 4.0;
    const decoyHp = Number(def.params.decoyMaxHp) || 260;
    const decoySpeed = Number(def.params.decoySpeed) || 138;
    const targetRoom = this.findNearestIntactDoorRoom(monster.x, monster.y, rooms);

    this.invisibilityTimer = dur;
    const d = this.decoyShadow;
    d.active = true;
    d.x = monster.x + monster.facing * 18;
    d.y = monster.y;
    d.hp = decoyHp;
    d.maxHp = decoyHp;
    d.dmg = Math.max(18, Math.round(monster.dmg * 0.75));
    d.speed = decoySpeed;
    d.atkCd = 0.25;
    d.remainingSec = dur;
    d.targetRoomId = targetRoom ? targetRoom.id : null;
    d.hitT = 0;
    d.facing = monster.facing;

    callbacks.playSound('click', 0.95);
    callbacks.addShockwave(monster.x, monster.y, 100, '#818cf8');
    callbacks.spawnParticles(monster.x, monster.y - 8, '#818cf8', 12, 95);
    callbacks.spawnFloat(monster.x, monster.y - 38, 'DECOY SHADOW + INVISIBLE (4s)!', '#818cf8');
    callbacks.onEventFeed?.(`${monster.name} vanished behind a Decoy Shadow!`, 'danger');
    return {
      ok: true,
      abilityId: def.id,
      manaSpent: def.manaCost,
      manaRemaining: this.mana,
      cooldownSec: def.cooldownSec,
    };
  }

  // ============================================================================
  // Projectile & Turret Interactions (Zero Allocations)
  // ============================================================================

  /**
   * Checks whether a survivor projectile segment strikes an active Parasite Cocoon (3 hits -> $150 bounty)
   * or a Cursed Mimic Crate (explodes into 3 mini-spiders that slow 4s).
   */
  handleSurvivorProjectileSegment(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    shooterId: string | undefined,
    callbacks: MonsterRaceEngineCallbacks,
  ): boolean {
    // 1. Parasite Cocoons (3 hits to break for $150 bounty)
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      if (!c.active) continue;
      if (segmentIntersectsCircle(ax, ay, bx, by, c.x, c.y, c.radius + 4)) {
        c.hitsRemaining -= 1;
        c.hitT = 0.18;
        callbacks.spawnParticles(c.x, c.y, '#fb7185', 6, 75);
        if (c.hitsRemaining <= 0) {
          const bounty =
            Number(MONSTER_RACES.blood_weaver.abilities[1].params.survivorBountyCash) || 150;
          c.active = false;
          c.roomId = null;
          callbacks.addShockwave(c.x, c.y, 70, '#facc15');
          callbacks.spawnParticles(c.x, c.y, '#facc15', 12, 105);
          callbacks.spawnFloat(c.x, c.y - 24, `COCOON BROKEN +$${bounty}!`, '#facc15');
          if (shooterId) {
            callbacks.onGrantSurvivorCash(shooterId, bounty, 'Parasite Cocoon Bounty');
          }
        } else {
          callbacks.spawnFloat(
            c.x,
            c.y - 22,
            `COCOON (${c.hitsRemaining}/${c.maxHits})`,
            '#fda4af',
          );
        }
        return true;
      }
    }

    // 2. Weaver Mimic Silver Crates (explodes on shot into 3 mini-spiders)
    for (let i = 0; i < this._mimicCrates.length; i++) {
      const mc = this._mimicCrates[i];
      if (!mc.active) continue;
      if (segmentIntersectsCircle(ax, ay, bx, by, mc.x, mc.y, mc.radius + 4)) {
        this.detonateMimicCrate(mc, shooterId ?? null, callbacks);
        return true;
      }
    }

    return false;
  }

  private detonateMimicCrate(
    crate: WeaverMimicCrateEntity,
    targetSurvivorId: string | null,
    callbacks: MonsterRaceEngineCallbacks,
  ): void {
    crate.active = false;
    const params = MONSTER_RACES.blood_weaver.abilities[2].params;
    const count = Number(params.spiderCount) || 3;
    const spiderDur = Number(params.spiderDurationSec) || 8;
    const spiderSpd = Number(params.spiderSpeed) || 148;

    let spawned = 0;
    for (let i = 0; i < this._miniSpiders.length && spawned < count; i++) {
      const sp = this._miniSpiders[i];
      if (sp.active) continue;
      const ang = (spawned / count) * Math.PI * 2;
      sp.active = true;
      sp.x = crate.x + Math.cos(ang) * 14;
      sp.y = crate.y + Math.sin(ang) * 14;
      sp.speed = spiderSpd;
      sp.remainingSec = spiderDur;
      sp.targetSurvivorId = targetSurvivorId;
      spawned++;
    }
    // Overwrite oldest slots if pool already full
    for (let i = 0; i < this._miniSpiders.length && spawned < count; i++) {
      const sp = this._miniSpiders[i];
      const ang = (spawned / count) * Math.PI * 2;
      sp.active = true;
      sp.x = crate.x + Math.cos(ang) * 14;
      sp.y = crate.y + Math.sin(ang) * 14;
      sp.speed = spiderSpd;
      sp.remainingSec = spiderDur;
      sp.targetSurvivorId = targetSurvivorId;
      spawned++;
    }

    callbacks.playSound('breach', 0.8);
    callbacks.addShake(6.0);
    callbacks.addShockwave(crate.x, crate.y, 92, '#f43f5e');
    callbacks.spawnParticles(crate.x, crate.y, '#f43f5e', 14, 115);
    callbacks.spawnFloat(crate.x, crate.y - 26, 'MIMIC AMBUSH! 3 SPIDERS!', '#f43f5e');
    callbacks.onEventFeed?.('A Cursed Mimic Crate erupted into 3 Mini-Spiders!', 'danger');
  }

  /** Returns active Decoy Shadow if within turret targeting range (tanks turret shots). */
  findDecoyShadowInRange(x: number, y: number, maxRange: number): DecoyShadowEntity | null {
    const d = this.decoyShadow;
    if (!d.active || d.hp <= 0) return null;
    const dx = d.x - x;
    const dy = d.y - y;
    return dx * dx + dy * dy <= maxRange * maxRange ? d : null;
  }

  damageDecoyShadow(dmg: number, callbacks: MonsterRaceEngineCallbacks): boolean {
    const d = this.decoyShadow;
    if (!d.active || d.hp <= 0) return false;
    d.hp = Math.max(0, d.hp - dmg);
    d.hitT = 0.14;
    callbacks.spawnParticles(d.x, d.y - 8, '#818cf8', 3, 60);
    if (d.hp <= 0) {
      d.active = false;
      d.targetRoomId = null;
      callbacks.spawnParticles(d.x, d.y, '#818cf8', 10, 90);
    }
    return true;
  }

  // ============================================================================
  // Per-Frame Update Loop (Zero Allocations)
  // ============================================================================

  update(
    dt: number,
    monster: Monster | null,
    survivors: readonly Survivor[],
    rooms: readonly Room[],
    callbacks: MonsterRaceEngineCallbacks,
  ): void {
    this.clockSec += dt;

    // 1. Passive Mana regeneration (+3/sec up to max 100)
    if (monster && monster.hp > 0 && this.mana < this.maxMana) {
      this.mana = Math.min(this.maxMana, this.mana + MANA_CONFIG.passiveRegenPerSec * dt);
    }

    // 2. Tick ability cooldowns
    if (this.cooldowns[0] > 0) this.cooldowns[0] = Math.max(0, this.cooldowns[0] - dt);
    if (this.cooldowns[1] > 0) this.cooldowns[1] = Math.max(0, this.cooldowns[1] - dt);
    if (this.cooldowns[2] > 0) this.cooldowns[2] = Math.max(0, this.cooldowns[2] - dt);

    // 3. Tick active race buff timers
    if (this.hunterLeapTimer > 0) this.hunterLeapTimer = Math.max(0, this.hunterLeapTimer - dt);
    if (this.eclipseHowlTimer > 0) {
      this.eclipseHowlTimer = Math.max(0, this.eclipseHowlTimer - dt);
      if (monster && monster.hp > 0 && this.eclipseHowlTimer > 0) {
        monster.blackoutT = Math.max(monster.blackoutT, this.eclipseHowlTimer);
      }
    }
    if (this.feralFuryTimer > 0) this.feralFuryTimer = Math.max(0, this.feralFuryTimer - dt);
    if (this.falseSkinTimer > 0) {
      this.falseSkinTimer = Math.max(0, this.falseSkinTimer - dt);
      if (this.falseSkinTimer <= 0) {
        this.falseSkinStrikeReady = false;
        this.disguisedAsSurvivorId = null;
      }
    }
    if (this.emeraldTeleportWindowTimer > 0) {
      this.emeraldTeleportWindowTimer = Math.max(0, this.emeraldTeleportWindowTimer - dt);
      if (this.emeraldTeleportWindowTimer <= 0) {
        this.emeraldTeleportTargetId = null;
      }
    }
    if (this.invisibilityTimer > 0) {
      this.invisibilityTimer = Math.max(0, this.invisibilityTimer - dt);
    }

    // 4. Tick survivor root & spider slow debuffs
    for (let i = 0; i < this._survivorDebuffs.length; i++) {
      const deb = this._survivorDebuffs[i];
      if (deb.rootTimer > 0) deb.rootTimer = Math.max(0, deb.rootTimer - dt);
      if (deb.slowTimer > 0) deb.slowTimer = Math.max(0, deb.slowTimer - dt);
    }

    // 5. Blood Weaver: Invisible Web trap triggers (2.5s root + ping)
    const webRootSec = Number(MONSTER_RACES.blood_weaver.abilities[0].params.rootDurationSec) || 2.5;
    const pingSec = Number(MONSTER_RACES.blood_weaver.abilities[0].params.pingDurationSec) || 3.0;
    for (let i = 0; i < this._webTraps.length; i++) {
      const w = this._webTraps[i];
      if (!w.active) continue;
      const rSq = w.radius * w.radius;
      for (let si = 0; si < survivors.length; si++) {
        const s = survivors[si];
        if (!s.alive) continue;
        const dx = s.x - w.x;
        const dy = s.y - w.y;
        if (dx * dx + dy * dy <= rSq) {
          w.active = false;
          const deb = this.getOrAllocSurvivorDebuff(s.id);
          deb.rootTimer = Math.max(deb.rootTimer, webRootSec);
          s.vx = 0;
          s.vy = 0;
          s.path.length = 0;
          this.spawnWebPing(s.x, s.y, pingSec);
          callbacks.playSound('click', 0.9);
          callbacks.addShockwave(s.x, s.y, 115, '#fda4af');
          callbacks.spawnParticles(s.x, s.y, '#fda4af', 12, 85);
          callbacks.spawnFloat(s.x, s.y - 28, 'WEBBED! ROOTED 2.5s', '#fda4af');
          callbacks.onEventFeed?.(`${s.name} stepped into a Blood Weaver web!`, 'danger');
          break;
        }
      }
    }

    for (let i = 0; i < this._webPings.length; i++) {
      const p = this._webPings[i];
      if (!p.active) continue;
      p.remainingSec -= dt;
      if (p.remainingSec <= 0) p.active = false;
    }

    // 6. Blood Weaver: Parasite Cocoons (18s duration, drains 35% room income -> Mana & XP)
    const cocoonParams = MONSTER_RACES.blood_weaver.abilities[1].params;
    const drainFraction = (Number(cocoonParams.incomeDrainPct) || 35) / 100;
    const manaPerCash = Number(cocoonParams.manaPerDrainedCash) || 0.45;
    const xpPerCash = Number(cocoonParams.xpPerDrainedCash) || 0.55;
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      if (!c.active) continue;
      c.remainingSec -= dt;
      if (c.hitT > 0) c.hitT = Math.max(0, c.hitT - dt);
      if (c.remainingSec <= 0) {
        c.active = false;
        c.roomId = null;
        callbacks.spawnParticles(c.x, c.y, '#fb7185', 8, 65);
        continue;
      }
      if (c.roomId !== null) {
        const rm = rooms[c.roomId];
        if (rm && rm.ownerId !== null) {
          const baseIncomePerSec = callbacks.getRoomIncomeRate(rm);
          // Reconstruct pre-drain base rate to drain 35% cleanly
          const preDrainRate = baseIncomePerSec / Math.max(0.1, 1 - drainFraction);
          const drainedCashDt = preDrainRate * drainFraction * dt;
          if (drainedCashDt > 0) {
            c.manaDrainAcc += drainedCashDt * manaPerCash;
            c.xpDrainAcc += drainedCashDt * xpPerCash;
            if (c.manaDrainAcc >= 1) {
              const wholeMana = Math.floor(c.manaDrainAcc);
              c.manaDrainAcc -= wholeMana;
              this.addMana(wholeMana);
            }
            if (c.xpDrainAcc >= 1) {
              const wholeXp = Math.floor(c.xpDrainAcc);
              c.xpDrainAcc -= wholeXp;
              callbacks.onGrantMonsterXp(wholeXp);
            }
          }
        }
      }
    }

    // 7. Blood Weaver: Mini-Spiders chase survivors and apply 4s slow
    const spiderSlowSec =
      Number(MONSTER_RACES.blood_weaver.abilities[2].params.slowDurationSec) || 4.0;
    const spiderSlowPct =
      (Number(MONSTER_RACES.blood_weaver.abilities[2].params.slowPct) || 35) / 100;
    for (let i = 0; i < this._miniSpiders.length; i++) {
      const sp = this._miniSpiders[i];
      if (!sp.active) continue;
      sp.remainingSec -= dt;
      sp.phase += dt * 16;
      if (sp.remainingSec <= 0) {
        sp.active = false;
        continue;
      }

      let target: Survivor | null = null;
      let bestDistSq = 340 * 340;
      for (let si = 0; si < survivors.length; si++) {
        const s = survivors[si];
        if (!s.alive) continue;
        const dx = s.x - sp.x;
        const dy = s.y - sp.y;
        const dSq = dx * dx + dy * dy;
        if (s.id === sp.targetSurvivorId && dSq <= 420 * 420) {
          target = s;
          break;
        }
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          target = s;
        }
      }
      if (!target) continue;

      const dx = target.x - sp.x;
      const dy = target.y - sp.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        const step = Math.min(dist, sp.speed * dt);
        callbacks.moveActorWithCollision(sp, (dx / dist) * step, (dy / dist) * step);
      } else {
        // Latch bite: apply 4s slow & despawn spider
        const deb = this.getOrAllocSurvivorDebuff(target.id);
        deb.slowTimer = Math.max(deb.slowTimer, spiderSlowSec);
        deb.slowPct = Math.max(deb.slowPct, spiderSlowPct);
        sp.active = false;
        callbacks.spawnParticles(target.x, target.y, '#f43f5e', 7, 75);
        callbacks.spawnFloat(target.x, target.y - 24, 'SPIDER VENOM! SLOW 4s', '#fb7185');
      }
    }

    // 8. Blood Lycan: Feral Fury Door Bleed DoT (4s)
    for (let i = 0; i < this._doorBleeds.length; i++) {
      const bleed = this._doorBleeds[i];
      if (bleed.remainingSec <= 0) continue;
      const rm = rooms[bleed.roomId];
      if (!rm || rm.doorBroken) {
        bleed.remainingSec = 0;
        continue;
      }
      bleed.remainingSec = Math.max(0, bleed.remainingSec - dt);
      bleed.tickAcc += dt;
      if (bleed.tickAcc >= 0.5) {
        bleed.tickAcc -= 0.5;
        const tickDmg = Math.max(1, Math.round(bleed.dps * 0.5));
        callbacks.onDoorDamaged(rm, tickDmg, 'FERAL BLEED');
      }
    }

    // 9. The Doppelganger: Fake Glowing Emeralds (smoke explosion + 2.5s stun + 3s teleport window)
    const baitParams = MONSTER_RACES.doppelganger.abilities[1].params;
    const baitRadius = Number(baitParams.triggerRadiusPx) || 28;
    const baitStunSec = Number(baitParams.stunDurationSec) || 2.5;
    const teleportWinSec = Number(baitParams.teleportWindowSec) || 3.0;
    const smokeDur = Number(baitParams.smokeDurationSec) || 3.0;
    const baitRadiusSq = baitRadius * baitRadius;

    for (let i = 0; i < this._fakeEmeralds.length; i++) {
      const fe = this._fakeEmeralds[i];
      if (!fe.active) continue;
      for (let si = 0; si < survivors.length; si++) {
        const s = survivors[si];
        if (!s.alive) continue;
        const dx = s.x - fe.x;
        const dy = s.y - fe.y;
        if (dx * dx + dy * dy <= baitRadiusSq) {
          fe.active = false;
          s.stunT = Math.max(s.stunT, baitStunSec);
          s.vx = 0;
          s.vy = 0;
          s.path.length = 0;
          this.emeraldTeleportWindowTimer = teleportWinSec;
          this.emeraldTeleportTargetId = s.id;
          this.emeraldTeleportTargetX = s.x;
          this.emeraldTeleportTargetY = s.y;
          this.spawnSmokeCloud(fe.x, fe.y, smokeDur);

          callbacks.playSound('breach', 0.8);
          callbacks.addShake(6.5);
          callbacks.addShockwave(fe.x, fe.y, 105, '#34d399');
          callbacks.spawnParticles(fe.x, fe.y, '#64748b', 16, 105);
          callbacks.spawnFloat(s.x, s.y - 28, 'EMERALD TRAP! STUNNED 2.5s', '#34d399');
          callbacks.onEventFeed?.(
            `${s.name} triggered Emerald Bait! Teleport window open (3s)!`,
            'danger',
          );
          break;
        }
      }
    }

    for (let i = 0; i < this._smokeClouds.length; i++) {
      const sc = this._smokeClouds[i];
      if (!sc.active) continue;
      sc.remainingSec -= dt;
      if (sc.remainingSec <= 0) sc.active = false;
    }

    // 10. The Doppelganger: Decoy Shadow (4s illusion attacking door & tanking turrets)
    const d = this.decoyShadow;
    if (d.active) {
      d.remainingSec -= dt;
      if (d.hitT > 0) d.hitT = Math.max(0, d.hitT - dt);
      if (d.atkCd > 0) d.atkCd = Math.max(0, d.atkCd - dt);

      if (d.remainingSec <= 0 || d.hp <= 0) {
        d.active = false;
        d.targetRoomId = null;
        callbacks.spawnParticles(d.x, d.y, '#818cf8', 10, 85);
      } else {
        let targetRoom: Room | null =
          d.targetRoomId !== null ? rooms[d.targetRoomId] ?? null : null;
        if (!targetRoom || targetRoom.doorBroken) {
          targetRoom = this.findNearestIntactDoorRoom(d.x, d.y, rooms);
          d.targetRoomId = targetRoom ? targetRoom.id : null;
        }
        if (targetRoom) {
          const tx = targetRoom.door.outX;
          const ty = targetRoom.door.outY;
          const dx = tx - d.x;
          const dy = ty - d.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 14) {
            const step = Math.min(dist, d.speed * dt);
            callbacks.moveActorWithCollision(d, (dx / dist) * step, (dy / dist) * step);
            if (Math.abs(dx) > 1) d.facing = dx > 0 ? 1 : -1;
          }
          const doorDx = Math.max(0, Math.abs(d.x - targetRoom.door.x) - 20);
          const doorDy = Math.max(0, Math.abs(d.y - targetRoom.door.y) - 40);
          const doorBoxDist = Math.hypot(doorDx, doorDy);
          const decoyAtkCd =
            Number(MONSTER_RACES.doppelganger.abilities[2].params.decoyAtkCd) || 1.05;
          if (doorBoxDist <= d.radius + 45 && d.atkCd <= 0) {
            d.atkCd = decoyAtkCd;
            callbacks.onDoorDamaged(targetRoom, d.dmg, 'DECOY SHADOW');
          }
        }
      }
    }
  }

  private spawnWebPing(x: number, y: number, durationSec: number): void {
    let slot = this._webPings[0];
    for (let i = 0; i < this._webPings.length; i++) {
      if (!this._webPings[i].active) {
        slot = this._webPings[i];
        break;
      }
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.remainingSec = durationSec;
    slot.maxSec = durationSec;
  }

  private spawnSmokeCloud(x: number, y: number, durationSec: number): void {
    let slot = this._smokeClouds[0];
    for (let i = 0; i < this._smokeClouds.length; i++) {
      if (!this._smokeClouds[i].active) {
        slot = this._smokeClouds[i];
        break;
      }
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = 48;
    slot.remainingSec = durationSec;
    slot.maxSec = durationSec;
  }

  private findNearestRoom(
    x: number,
    y: number,
    rooms: readonly Room[],
    maxDist: number,
  ): Room | null {
    let best: Room | null = null;
    let bestDistSq = maxDist * maxDist;
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      const dx = rm.door.x - x;
      const dy = rm.door.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = rm;
      }
    }
    return best;
  }

  private findNearestIntactDoorRoom(x: number, y: number, rooms: readonly Room[]): Room | null {
    let bestOccupied: Room | null = null;
    let bestOccupiedDistSq = Infinity;
    let bestAny: Room | null = null;
    let bestAnyDistSq = Infinity;

    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      if (rm.doorBroken) continue;
      const dx = rm.door.x - x;
      const dy = rm.door.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestAnyDistSq) {
        bestAnyDistSq = dSq;
        bestAny = rm;
      }
      if (rm.ownerId !== null && dSq < bestOccupiedDistSq) {
        bestOccupiedDistSq = dSq;
        bestOccupied = rm;
      }
    }
    return bestOccupied ?? bestAny;
  }

  // ============================================================================
  // Geometric Canvas Renderer (Zero Per-Frame Allocations)
  // ============================================================================

  /**
   * Renders all active race constructs & effects (webs, cocoons, mimic crates, mini-spiders,
   * fake emeralds, smoke clouds, and shadow decoy) using pure geometric Canvas primitives.
   */
  renderRaceEntities(
    ctx: CanvasRenderingContext2D,
    time = this.clockSec,
    isSurvivorView = false,
  ): void {
    // 1. Blood Weaver: Faint Web Traps
    const webAlpha = isSurvivorView ? 0.22 : 0.62;
    for (let i = 0; i < this._webTraps.length; i++) {
      const w = this._webTraps[i];
      if (!w.active) continue;
      ctx.save();
      ctx.globalAlpha = webAlpha;
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
      ctx.arc(w.x, w.y, w.radius * 0.55, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      for (let s = 0; s < 6; s++) {
        const ang = (s / 6) * Math.PI * 2;
        ctx.moveTo(w.x, w.y);
        ctx.lineTo(w.x + Math.cos(ang) * w.radius, w.y + Math.sin(ang) * w.radius);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2. Web Root Ping Rings
    for (let i = 0; i < this._webPings.length; i++) {
      const p = this._webPings[i];
      if (!p.active) continue;
      const prog = 1 - p.remainingSec / Math.max(0.1, p.maxSec);
      const pulseR = 16 + ((prog * 3) % 1) * 52;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - ((prog * 3) % 1)) * 0.85;
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Blood Weaver: Parasite Cocoons
    for (let i = 0; i < this._cocoons.length; i++) {
      const c = this._cocoons[i];
      if (!c.active) continue;
      const pulse = 1 + Math.sin(time * 6 + c.id) * 0.08;
      ctx.save();
      ctx.fillStyle = c.hitT > 0 ? '#ffffff' : '#9f1239';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 13 * pulse, 17 * pulse, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 3-hit pips above cocoon
      for (let h = 0; h < c.maxHits; h++) {
        ctx.fillStyle = h < c.hitsRemaining ? '#fb7185' : 'rgba(15, 23, 42, 0.7)';
        ctx.fillRect(c.x - 10 + h * 8, c.y - 24, 5, 4);
      }
      ctx.restore();
    }

    // 4. Blood Weaver: Cursed Silver Mimic Crates
    for (let i = 0; i < this._mimicCrates.length; i++) {
      const mc = this._mimicCrates[i];
      if (!mc.active) continue;
      const half = 15;
      ctx.save();
      ctx.fillStyle = '#94a3b8';
      ctx.strokeStyle = isSurvivorView ? '#e2e8f0' : '#f43f5e';
      ctx.lineWidth = 2;
      ctx.fillRect(mc.x - half, mc.y - half, half * 2, half * 2);
      ctx.strokeRect(mc.x - half, mc.y - half, half * 2, half * 2);

      // Metallic cross straps
      ctx.beginPath();
      ctx.moveTo(mc.x - half, mc.y);
      ctx.lineTo(mc.x + half, mc.y);
      ctx.moveTo(mc.x, mc.y - half);
      ctx.lineTo(mc.x, mc.y + half);
      ctx.stroke();

      if (!isSurvivorView) {
        // Subtle crimson eye tell only visible to the Monster
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.arc(mc.x, mc.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Blood Weaver: Mini-Spiders
    for (let i = 0; i < this._miniSpiders.length; i++) {
      const sp = this._miniSpiders[i];
      if (!sp.active) continue;
      const wiggle = Math.sin(sp.phase) * 2.5;
      ctx.save();
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 4 pairs of geometric spider legs
      ctx.beginPath();
      for (let l = -1; l <= 1; l++) {
        const oy = l * 3;
        ctx.moveTo(sp.x - 5, sp.y + oy);
        ctx.lineTo(sp.x - 11, sp.y + oy + (l % 2 === 0 ? wiggle : -wiggle));
        ctx.moveTo(sp.x + 5, sp.y + oy);
        ctx.lineTo(sp.x + 11, sp.y + oy + (l % 2 === 0 ? -wiggle : wiggle));
      }
      ctx.stroke();
      ctx.restore();
    }

    // 6. The Doppelganger: Fake Glowing Emeralds
    for (let i = 0; i < this._fakeEmeralds.length; i++) {
      const fe = this._fakeEmeralds[i];
      if (!fe.active) continue;
      const bob = Math.sin(time * 5 + fe.id) * 2.5;
      const cy = fe.y + bob;
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.beginPath();
      ctx.arc(fe.x, cy, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = isSurvivorView ? '#a7f3d0' : '#c084fc';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(fe.x, cy - 9);
      ctx.lineTo(fe.x + 7, cy);
      ctx.lineTo(fe.x, cy + 9);
      ctx.lineTo(fe.x - 7, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Emerald Bait Smoke Clouds
    for (let i = 0; i < this._smokeClouds.length; i++) {
      const sc = this._smokeClouds[i];
      if (!sc.active) continue;
      const alpha = Math.min(0.7, (sc.remainingSec / Math.max(0.1, sc.maxSec)) * 0.75);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // 8. The Doppelganger: Decoy Shadow Illusion
    const d = this.decoyShadow;
    if (d.active) {
      ctx.save();
      ctx.globalAlpha = 0.72 + Math.sin(time * 12) * 0.12;
      ctx.fillStyle = d.hitT > 0 ? '#ffffff' : '#312e81';
      ctx.strokeStyle = '#818cf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(d.x, d.y - 6, d.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing twin eyes
      ctx.fillStyle = '#c4b5fd';
      ctx.fillRect(d.x + d.facing * 4 - 4, d.y - 10, 3, 3);
      ctx.fillRect(d.x + d.facing * 4 + 2, d.y - 10, 3, 3);

      // HP bar above decoy
      const hpPct = Math.max(0, Math.min(1, d.hp / Math.max(1, d.maxHp)));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(d.x - 16, d.y - 28, 32, 4);
      ctx.fillStyle = '#818cf8';
      ctx.fillRect(d.x - 16, d.y - 28, 32 * hpPct, 4);
      ctx.restore();
    }
  }
}

/**
 * Standalone geometric Canvas render helper for active Monster Race entities.
 * Zero per-frame allocations for 60 FPS rendering.
 */
export function renderRaceEntities(
  ctx: CanvasRenderingContext2D,
  engine?: MonsterRaceEngine,
  time?: number,
  isSurvivorView = false,
): void {
  if (!engine) return;
  engine.renderRaceEntities(ctx, time, isSurvivorView);
}
