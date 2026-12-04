import { MONSTER_SKILLS } from './monsterSkills';
import type { Monster, Survivor } from '../game/types';

export interface HellZoneBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly gateX: number;
  readonly gateY: number;
  readonly gateHalfW: number;
}

export interface HellZoneConfig {
  readonly bounds: HellZoneBounds;
  /** Optional future tile texture asset path hook for lava/obsidian ground art */
  tileTexturePath?: string;
  /** Optional future sprite asset path hook for Hell Demons */
  demonSpritePath?: string;
  /** Optional future sprite asset path hook for Blood Crystal pickups */
  crystalSpritePath?: string;
}

export interface HellZoneFrustum {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type HellDemonAtkPhase = 'idle' | 'windup' | 'strike' | 'recover';
export type HellDemonAtkType = 'cleave' | 'thrust';

export interface HellDemon {
  readonly id: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  atkCd: number;
  hitT: number;
  aggro: boolean;
  patrolPhase: number;
  facing: 1 | -1;
  aimAngle: number;
  lungeX: number;
  lungeY: number;
  atkPhase: HellDemonAtkPhase;
  atkPhaseT: number;
  atkWindupDur: number;
  atkType: HellDemonAtkType;
  atkHeading: number;
  strafeSign: 1 | -1;
  swordTrailT: number;
  perfectDodgedThisSwing: boolean;
}

export interface BloodCrystalPickup {
  readonly id: number;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  collectDelay: number;
  pulseSeed: number;
}

export interface HellZoneCallbacks {
  onGrantMonsterXp: (xp: number) => void;
  onBloodCrystalCollected: (totalCollected: number, x: number, y: number) => void;
  onSurvivorLavaDeath: (survivor: Survivor) => void;
  onMonsterDemonHit?: (x: number, y: number, dmg: number, killedDemon: boolean) => void;
  onDemonCounterHit?: (x: number, y: number, dmg: number) => void;
  onMonsterPerfectDodgeDemon?: (demonX: number, demonY: number) => void;
  spawnParticles: (x: number, y: number, col: string, count: number, speed: number) => void;
  spawnFloat: (x: number, y: number, text: string, col: string) => void;
  spawnSlashArc: (
    x: number,
    y: number,
    angle: number,
    style?: {
      col?: string;
      radius?: number;
      spread?: number;
      kind?: 'claw' | 'sword' | 'thrust' | 'club' | 'perfect';
    },
  ) => void;
  playSound: (
    sound: 'bang' | 'cash' | 'breach' | 'click' | 'swordWindup' | 'swordSlash',
    intensity?: number,
  ) => void;
  addShake: (amount: number) => void;
}

interface LavaPoolPrimitive {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly phase: number;
}

interface HellEmber {
  x: number;
  y: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  hot: boolean;
}

export const HELL_ZONE_BOUNDS: HellZoneBounds = {
  minX: 0,
  maxX: 720,
  minY: 1280,
  maxY: 1680,
  gateX: 360,
  gateY: 1280,
  gateHalfW: 80,
};

export const DEFAULT_HELL_ZONE_CONFIG: HellZoneConfig = {
  bounds: HELL_ZONE_BOUNDS,
};

export const HELL_ZONE_SURVIVOR_LAVA_DPS_PCT = 0.1; // 10% max HP/sec continuous burn
export const HELL_ZONE_SURVIVOR_SPEED_MULT = 0.75; // -25% movement speed
export const HELL_ZONE_MONSTER_REGEN_PCT = 0.06; // 6% max HP/sec out-of-combat regen
export const HELL_ZONE_OUT_OF_COMBAT_SEC = 3.0;

export const HELL_DEMON_COUNT = 4; // 3-4 active demons
export const HELL_DEMON_RESPAWN_SEC = 30.0; // Respawn every 30s
export const HELL_DEMON_BASE_HP = 80; // ~4 Monster hits at Lv1 (scales to 4x monster dmg on spawn)
export const HELL_DEMON_COUNTER_DMG_PCT = 0.05; // 5% Monster max HP per hit -> ~15% per 4-hit kill
export const HELL_DEMON_KILL_XP = 35; // Monster in-match XP granted per Demon kill
export const HELL_DEMON_BASE_CRYSTAL_DROP_CHANCE = 0.55; // 55% base Blood Crystal drop chance

const INFERNAL_FEAST_PARAMS = MONSTER_SKILLS.infernal_feast.params;
export const INFERNAL_FEAST_DEMON_DMG_MULT =
  1 - Number(INFERNAL_FEAST_PARAMS.demonDamageTakenReductionPct) / 100; // 0.5x (halved)
export const INFERNAL_FEAST_CRYSTAL_DROP_BONUS =
  Number(INFERNAL_FEAST_PARAMS.crystalDropChanceBonusPct) / 100; // +0.15 (+15%)

const MAX_BLOOD_CRYSTALS = 12;
const EMBER_POOL_SIZE = 24;
const SURVIVOR_TIMER_CAP = 8;
const DEMON_AGGRO_RANGE = 165;
const DEMON_MOVE_SPEED = 64;
const DEMON_PATROL_RADIUS = 26;
const MONSTER_ATTACK_DEMON_RANGE_PAD = 32;
const CRYSTAL_PICKUP_RANGE_PAD = 20;
const DEMON_CLEAVE_WINDUP = 0.56;
const DEMON_THRUST_WINDUP = 0.52;
const DEMON_STRIKE_DUR = 0.16;
const DEMON_RECOVER_DUR = 0.36;
const DEMON_CLEAVE_RADIUS = 58;
const DEMON_CLEAVE_HALF_ARC = 1.12; // ~128 deg wide sword sweep
const DEMON_THRUST_LENGTH = 74;
const DEMON_THRUST_HALF_W = 16;
const TWO_PI = 6.2831853;
const DASH_TELEGRAPH: number[] = [5, 4];
const DASH_EMPTY: number[] = [];

const DEMON_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [152, 1412],
  [568, 1412],
  [216, 1584],
  [504, 1584],
];

const LAVA_POOLS: readonly LavaPoolPrimitive[] = [
  { x: 28, y: 1326, w: 184, h: 74, phase: 0.0 },
  { x: 508, y: 1326, w: 184, h: 74, phase: 1.7 },
  { x: 64, y: 1476, w: 224, h: 92, phase: 3.1 },
  { x: 432, y: 1476, w: 224, h: 92, phase: 4.5 },
  { x: 274, y: 1384, w: 172, h: 58, phase: 2.3 },
  { x: 248, y: 1592, w: 224, h: 62, phase: 5.2 },
];

/**
 * Opens a 4-tile-wide (160px) southern archway on the castle's bottom wall row (cols 7..10),
 * aligned directly with the central corridor so actors can walk into the Hell Zone.
 */
export function openHellZoneGate(tileMap: readonly Uint8Array[]): void {
  const bottomRowIdx = tileMap.length - 1;
  if (bottomRowIdx < 0) return;
  const row = tileMap[bottomRowIdx];
  if (!row || row.length < 11) return;
  row[7] = 4;
  row[8] = 4;
  row[9] = 4;
  row[10] = 4;
}

export function isPointInHellZone(
  x: number,
  y: number,
  bounds: HellZoneBounds = HELL_ZONE_BOUNDS,
): boolean {
  return y >= bounds.minY && y <= bounds.maxY && x >= bounds.minX && x <= bounds.maxX;
}

/**
 * Self-contained Hell Zone simulation & geometric canvas renderer.
 * Designed with pre-allocated entity/ember pools for zero per-frame allocations at 60 FPS on mobile.
 */
export class HellZoneSystem {
  readonly bounds: HellZoneBounds;
  readonly config: HellZoneConfig;
  readonly demons: readonly HellDemon[];
  readonly bloodCrystals: readonly BloodCrystalPickup[];

  collectedBloodCrystals = 0;
  demonsKilled = 0;
  isMonsterRegening = false;

  private readonly _demons: HellDemon[];
  private readonly _bloodCrystals: BloodCrystalPickup[];
  private readonly _embers: HellEmber[];
  private readonly _survivorBurnVfxTimers = new Float32Array(SURVIVOR_TIMER_CAP);
  private monsterCombatTimer = 0;
  private monsterRegenVfxTimer = 0;
  private rng: () => number;

  // Optional cached tile texture pattern (lazy-initialized once when tileTexturePath is set)
  private tileImage: HTMLImageElement | null = null;
  private tilePattern: CanvasPattern | null = null;
  private tileImageLoadedPath: string | undefined = undefined;

  constructor(config?: Partial<HellZoneConfig>, rng: () => number = Math.random) {
    this.bounds = config?.bounds ?? HELL_ZONE_BOUNDS;
    this.config = {
      bounds: this.bounds,
      tileTexturePath: config?.tileTexturePath,
      demonSpritePath: config?.demonSpritePath,
      crystalSpritePath: config?.crystalSpritePath,
    };
    this.rng = rng;

    this._demons = new Array<HellDemon>(HELL_DEMON_COUNT);
    for (let i = 0; i < HELL_DEMON_COUNT; i++) {
      const anchor = DEMON_ANCHORS[i];
      this._demons[i] = {
        id: i + 1,
        x: anchor[0],
        y: anchor[1],
        homeX: anchor[0],
        homeY: anchor[1],
        radius: 15,
        hp: HELL_DEMON_BASE_HP,
        maxHp: HELL_DEMON_BASE_HP,
        alive: true,
        respawnTimer: 0,
        atkCd: 0.35,
        hitT: 0,
        aggro: false,
        patrolPhase: i * 1.57,
        facing: i % 2 === 0 ? 1 : -1,
        aimAngle: i % 2 === 0 ? 0 : Math.PI,
        lungeX: 0,
        lungeY: 0,
        atkPhase: 'idle',
        atkPhaseT: 0,
        atkWindupDur: DEMON_CLEAVE_WINDUP,
        atkType: i % 2 === 0 ? 'cleave' : 'thrust',
        atkHeading: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
        swordTrailT: 0,
        perfectDodgedThisSwing: false,
      };
    }
    this.demons = this._demons;

    this._bloodCrystals = new Array<BloodCrystalPickup>(MAX_BLOOD_CRYSTALS);
    for (let i = 0; i < MAX_BLOOD_CRYSTALS; i++) {
      this._bloodCrystals[i] = {
        id: i + 1,
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        collectDelay: 0,
        pulseSeed: i * 1.13,
      };
    }
    this.bloodCrystals = this._bloodCrystals;

    this._embers = new Array<HellEmber>(EMBER_POOL_SIZE);
    for (let i = 0; i < EMBER_POOL_SIZE; i++) {
      const maxLife = 1.2 + (i % 5) * 0.35;
      this._embers[i] = {
        x: this.bounds.minX + 20 + ((i * 67) % (this.bounds.maxX - this.bounds.minX - 40)),
        y: this.bounds.minY + 24 + ((i * 53) % (this.bounds.maxY - this.bounds.minY - 40)),
        vy: 14 + (i % 4) * 5,
        size: i % 3 === 0 ? 3 : 2,
        life: (i / EMBER_POOL_SIZE) * maxLife,
        maxLife,
        hot: i % 3 === 0,
      };
    }
  }

  setRng(rng: () => number): void {
    this.rng = rng;
  }

  reset(monsterBaseDmg?: number): void {
    this.collectedBloodCrystals = 0;
    this.demonsKilled = 0;
    this.isMonsterRegening = false;
    this.monsterCombatTimer = 0;
    this.monsterRegenVfxTimer = 0;
    this._survivorBurnVfxTimers.fill(0);

    const hp = this.computeDemonMaxHp(monsterBaseDmg);
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      d.x = d.homeX;
      d.y = d.homeY;
      d.hp = hp;
      d.maxHp = hp;
      d.alive = true;
      d.respawnTimer = 0;
      d.atkCd = 0.35;
      d.hitT = 0;
      d.aggro = false;
      d.patrolPhase = i * 1.57;
      d.facing = i % 2 === 0 ? 1 : -1;
      d.aimAngle = i % 2 === 0 ? 0 : Math.PI;
      d.lungeX = 0;
      d.lungeY = 0;
      d.atkPhase = 'idle';
      d.atkPhaseT = 0;
      d.atkWindupDur = DEMON_CLEAVE_WINDUP;
      d.atkType = i % 2 === 0 ? 'cleave' : 'thrust';
      d.atkHeading = 0;
      d.strafeSign = i % 2 === 0 ? 1 : -1;
      d.swordTrailT = 0;
      d.perfectDodgedThisSwing = false;
    }

    for (let i = 0; i < this._bloodCrystals.length; i++) {
      const c = this._bloodCrystals[i];
      c.active = false;
      c.vx = 0;
      c.vy = 0;
      c.collectDelay = 0;
    }
  }

  isInside(x: number, y: number): boolean {
    return (
      y >= this.bounds.minY &&
      y <= this.bounds.maxY &&
      x >= this.bounds.minX &&
      x <= this.bounds.maxX
    );
  }

  getSurvivorSpeedMultiplier(x: number, y: number): number {
    return this.isInside(x, y) ? HELL_ZONE_SURVIVOR_SPEED_MULT : 1;
  }

  getActiveDemonCount(): number {
    let count = 0;
    for (let i = 0; i < this._demons.length; i++) {
      if (this._demons[i].alive) count++;
    }
    return count;
  }

  getActiveBloodCrystalCount(): number {
    let count = 0;
    for (let i = 0; i < this._bloodCrystals.length; i++) {
      if (this._bloodCrystals[i].active) count++;
    }
    return count;
  }

  markMonsterCombat(): void {
    this.monsterCombatTimer = HELL_ZONE_OUT_OF_COMBAT_SEC;
    this.isMonsterRegening = false;
  }

  isMonsterOutOfCombat(): boolean {
    return this.monsterCombatTimer <= 0;
  }

  /**
   * Returns true if any living Hell Demon is currently winding up a sword telegraph
   * that threatens (x, y) — used both for HUD Dodge pulse and Perfect Dodge early-read detection.
   */
  hasActiveTelegraphThreatening(x: number, y: number, pad = 26): boolean {
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive || d.atkPhase !== 'windup') continue;
      if (this.isPointInDemonStrikeZone(d, x, y, pad)) return true;
    }
    return false;
  }

  /**
   * Checks if a Monster dodge just evaded an imminent Hell Demon sword telegraph (<0.26s left)
   * and marks that swing as perfect-dodged so it cannot double-trigger.
   */
  tryClaimImminentTelegraphDodge(x: number, y: number): { x: number; y: number } | null {
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive || d.atkPhase !== 'windup' || d.perfectDodgedThisSwing) continue;
      if (d.atkPhaseT <= 0.28 && this.isPointInDemonStrikeZone(d, x, y, 22)) {
        d.perfectDodgedThisSwing = true;
        return { x: d.x, y: d.y };
      }
    }
    return null;
  }

  private isPointInDemonStrikeZone(
    d: HellDemon,
    tx: number,
    ty: number,
    extraRadius: number,
  ): boolean {
    const dx = tx - d.x;
    const dy = ty - d.y;
    const dist = Math.hypot(dx, dy);
    if (d.atkType === 'cleave') {
      if (dist > DEMON_CLEAVE_RADIUS + extraRadius) return false;
      if (dist <= 16) return true;
      let diff = Math.atan2(dy, dx) - d.atkHeading;
      while (diff > Math.PI) diff -= TWO_PI;
      while (diff < -Math.PI) diff += TWO_PI;
      return Math.abs(diff) <= DEMON_CLEAVE_HALF_ARC + 0.16;
    }
    // Piercing Thrust oriented corridor check
    const c = Math.cos(d.atkHeading);
    const s = Math.sin(d.atkHeading);
    const forward = dx * c + dy * s;
    const lateral = Math.abs(-dx * s + dy * c);
    return (
      forward >= -10 &&
      forward <= DEMON_THRUST_LENGTH + extraRadius &&
      lateral <= DEMON_THRUST_HALF_W + extraRadius * 0.65
    );
  }

  clampActor(actor: { x: number; y: number; radius: number }): void {
    if (actor.y < this.bounds.minY) return;
    const r = actor.radius;
    const minX = this.bounds.minX + r;
    const maxX = this.bounds.maxX - r;
    const maxY = this.bounds.maxY - r;
    if (actor.x < minX) actor.x = minX;
    else if (actor.x > maxX) actor.x = maxX;
    if (actor.y > maxY) actor.y = maxY;
  }

  /**
   * Attempts a Monster melee attack against the nearest living Hell Demon in range.
   * Returns true if a Hell Demon was struck (consuming the Monster's attack swing).
   */
  tryMonsterAttackDemon(
    monster: Monster,
    dmg: number,
    atkCd: number,
    hasInfernalFeast: boolean,
    callbacks: HellZoneCallbacks,
  ): boolean {
    if (monster.hp <= 0 || monster.atkCd > 0) return false;

    let bestDemon: HellDemon | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive) continue;
      const dx = d.x - monster.x;
      const dy = d.y - monster.y;
      const maxRange = monster.radius + d.radius + MONSTER_ATTACK_DEMON_RANGE_PAD;
      const distSq = dx * dx + dy * dy;
      if (distSq <= maxRange * maxRange && distSq < bestDistSq) {
        bestDistSq = distSq;
        bestDemon = d;
      }
    }

    if (!bestDemon) return false;

    monster.atkCd = atkCd;
    monster.atkAnimT = 0.28;
    monster.facing = bestDemon.x >= monster.x ? 1 : -1;
    const dist = Math.max(1, Math.sqrt(bestDistSq));
    monster.lungeX = ((bestDemon.x - monster.x) / dist) * 16;
    monster.lungeY = ((bestDemon.y - monster.y) / dist) * 16;

    this.markMonsterCombat();

    if (!bestDemon.aggro) {
      bestDemon.aggro = true;
      // Trigger prompt first counter-swing so head-to-head kills land 3 hits (~15% Monster HP)
      bestDemon.atkCd = Math.max(bestDemon.atkCd, 0.32);
    }

    bestDemon.hp = Math.max(0, bestDemon.hp - dmg);
    bestDemon.hitT = 0.2;

    callbacks.playSound('bang', 0.85);
    callbacks.addShake(5);
    callbacks.spawnSlashArc(
      bestDemon.x,
      bestDemon.y - 4,
      Math.atan2(bestDemon.y - monster.y, bestDemon.x - monster.x),
    );
    callbacks.spawnParticles(bestDemon.x, bestDemon.y, '#f97316', 7, 96);
    callbacks.spawnFloat(bestDemon.x, bestDemon.y - 22, `-${dmg}`, '#fda4af');

    const killed = bestDemon.hp <= 0;
    if (killed) {
      bestDemon.alive = false;
      bestDemon.aggro = false;
      bestDemon.respawnTimer = HELL_DEMON_RESPAWN_SEC;
      this.demonsKilled += 1;

      callbacks.playSound('breach', 0.7);
      callbacks.addShake(7.5);
      callbacks.spawnParticles(bestDemon.x, bestDemon.y, '#ef4444', 12, 125);
      callbacks.spawnFloat(
        bestDemon.x,
        bestDemon.y - 34,
        `+${HELL_DEMON_KILL_XP} XP`,
        '#fb923c',
      );
      callbacks.onGrantMonsterXp(HELL_DEMON_KILL_XP);

      const dropChance =
        HELL_DEMON_BASE_CRYSTAL_DROP_CHANCE +
        (hasInfernalFeast ? INFERNAL_FEAST_CRYSTAL_DROP_BONUS : 0);
      if (this.rng() < dropChance) {
        this.spawnBloodCrystal(bestDemon.x, bestDemon.y);
      }
    }

    callbacks.onMonsterDemonHit?.(bestDemon.x, bestDemon.y, dmg, killed);
    return true;
  }

  /**
   * Zero-allocation per-frame simulation step for Hell Zone hazards, regen, demons, and crystals.
   */
  update(
    dt: number,
    survivors: readonly Survivor[],
    monster: Monster | null,
    monsterBaseAtkCd: number,
    hasInfernalFeast: boolean,
    callbacks: HellZoneCallbacks,
  ): void {
    // 1. Update ambient geometric embers in-place
    const bMinX = this.bounds.minX;
    const bMaxX = this.bounds.maxX;
    const bMinY = this.bounds.minY;
    const bMaxY = this.bounds.maxY;
    const spanX = bMaxX - bMinX - 32;
    const spanY = bMaxY - bMinY - 32;
    for (let i = 0; i < this._embers.length; i++) {
      const e = this._embers[i];
      e.y -= e.vy * dt;
      e.life -= dt;
      if (e.life <= 0 || e.y < bMinY + 6) {
        e.x = bMinX + 16 + this.rng() * spanX;
        e.y = bMinY + 24 + this.rng() * spanY;
        e.life = e.maxLife;
      }
    }

    // 2. Clamp Survivors in Hell Zone & apply continuous lava burn (10% max HP/sec)
    const survCount = survivors.length;
    for (let i = 0; i < survCount; i++) {
      const s = survivors[i];
      if (!s.alive) {
        if (i < SURVIVOR_TIMER_CAP) this._survivorBurnVfxTimers[i] = 0;
        continue;
      }
      this.clampActor(s);

      if (this.isInside(s.x, s.y)) {
        const burnDmg = s.maxHp * HELL_ZONE_SURVIVOR_LAVA_DPS_PCT * dt;
        s.hp -= burnDmg;
        if (i < SURVIVOR_TIMER_CAP) {
          this._survivorBurnVfxTimers[i] -= dt;
          if (this._survivorBurnVfxTimers[i] <= 0) {
            this._survivorBurnVfxTimers[i] = 0.65;
            s.hitT = Math.max(s.hitT, 0.14);
            callbacks.spawnParticles(s.x, s.y + 4, '#f97316', 3, 55);
            callbacks.spawnFloat(s.x, s.y - 20, 'LAVA BURN!', '#fb923c');
          }
        }
        if (s.hp <= 0) {
          s.hp = 0;
          callbacks.onSurvivorLavaDeath(s);
        }
      } else if (i < SURVIVOR_TIMER_CAP) {
        this._survivorBurnVfxTimers[i] = 0;
      }
    }

    // 3. Monster bounds clamp, combat timer & passive out-of-combat regen (6% max HP/sec)
    const monsterAlive = Boolean(monster && monster.hp > 0);
    if (monster && monsterAlive) {
      this.clampActor(monster);
      if (monster.hitT > 0 || monster.atkAnimT > 0) {
        this.monsterCombatTimer = HELL_ZONE_OUT_OF_COMBAT_SEC;
      } else if (this.monsterCombatTimer > 0) {
        this.monsterCombatTimer = Math.max(0, this.monsterCombatTimer - dt);
      }
    } else {
      this.isMonsterRegening = false;
    }

    const monsterInHell = Boolean(monster && monsterAlive && this.isInside(monster.x, monster.y));

    // 4. Update Hell Demons (sword-armed warriors with telegraphed Cleave & Thrust attacks, flanking & 30s respawn)
    const counterCd = Math.max(0.85, monsterBaseAtkCd * 1.08);
    const demonLungeDamp = Math.exp(-13 * dt);

    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive) {
        d.respawnTimer -= dt;
        if (d.respawnTimer <= 0) {
          const nextMaxHp = this.computeDemonMaxHp(monster?.dmg);
          d.x = d.homeX;
          d.y = d.homeY;
          d.hp = nextMaxHp;
          d.maxHp = nextMaxHp;
          d.alive = true;
          d.respawnTimer = 0;
          d.atkCd = 0.35;
          d.hitT = 0;
          d.aggro = false;
          d.lungeX = 0;
          d.lungeY = 0;
          d.atkPhase = 'idle';
          d.atkPhaseT = 0;
          d.swordTrailT = 0;
          d.perfectDodgedThisSwing = false;
          callbacks.spawnParticles(d.x, d.y, '#ef4444', 8, 80);
        }
        continue;
      }

      if (d.hitT > 0) d.hitT = Math.max(0, d.hitT - dt);
      if (d.atkCd > 0) d.atkCd = Math.max(0, d.atkCd - dt);
      if (d.swordTrailT > 0) d.swordTrailT = Math.max(0, d.swordTrailT - dt);
      d.lungeX *= demonLungeDamp;
      d.lungeY *= demonLungeDamp;
      d.patrolPhase += dt;

      // Step active sword attack state machine (windup -> strike -> recover -> idle)
      if (d.atkPhase !== 'idle') {
        d.atkPhaseT = Math.max(0, d.atkPhaseT - dt);
        if (d.atkPhase === 'windup') {
          // Slow menacing creep during windup while keeping heading locked so player can read & dodge!
          const creep = DEMON_MOVE_SPEED * 0.16 * dt;
          d.x += Math.cos(d.atkHeading) * creep;
          d.y += Math.sin(d.atkHeading) * creep;
          this.clampDemonToHell(d);

          if (d.atkPhaseT <= 0) {
            d.atkPhase = 'strike';
            d.atkPhaseT = DEMON_STRIKE_DUR;
            d.swordTrailT = 0.24;
            d.atkCd = counterCd;

            const hCos = Math.cos(d.atkHeading);
            const hSin = Math.sin(d.atkHeading);
            const isThrust = d.atkType === 'thrust';
            const lungeAmp = isThrust ? 26 : 16;
            d.lungeX = hCos * lungeAmp;
            d.lungeY = hSin * lungeAmp;
            if (isThrust) {
              d.x += hCos * 16;
              d.y += hSin * 16;
              this.clampDemonToHell(d);
            }

            callbacks.playSound('swordSlash', 0.95);
            callbacks.spawnSlashArc(
              d.x + hCos * (isThrust ? 26 : 14),
              d.y + hSin * (isThrust ? 26 : 14),
              d.atkHeading,
              {
                col: isThrust ? '#fef08a' : '#fb923c',
                radius: isThrust ? 56 : DEMON_CLEAVE_RADIUS - 4,
                spread: isThrust ? 0.34 : DEMON_CLEAVE_HALF_ARC,
                kind: isThrust ? 'thrust' : 'sword',
              },
            );
            callbacks.spawnParticles(
              d.x + hCos * 24,
              d.y + hSin * 24,
              isThrust ? '#fde047' : '#f97316',
              8,
              118,
            );

            // Spatial hit check against Monster (rewarding clean dodge or i-frame Perfect Dodge!)
            if (monster && monsterAlive && monsterInHell) {
              const inZone = this.isPointInDemonStrikeZone(
                d,
                monster.x,
                monster.y,
                monster.radius * 0.65,
              );
              if (inZone) {
                if ((monster.dodgeIframeT ?? 0) > 0) {
                  if (!d.perfectDodgedThisSwing) {
                    d.perfectDodgedThisSwing = true;
                    callbacks.onMonsterPerfectDodgeDemon?.(d.x, d.y);
                  }
                } else {
                  const pct = isThrust
                    ? HELL_DEMON_COUNTER_DMG_PCT * 1.45
                    : HELL_DEMON_COUNTER_DMG_PCT * 1.25;
                  const baseDmg = monster.maxHp * pct;
                  const dmgMult = hasInfernalFeast ? INFERNAL_FEAST_DEMON_DMG_MULT : 1;
                  const counterDmg = Math.max(1, Math.round(baseDmg * dmgMult));

                  monster.hp = Math.max(0, monster.hp - counterDmg);
                  monster.hitT = Math.max(monster.hitT, 0.18);
                  this.markMonsterCombat();
                  callbacks.addShake(isThrust ? 6.5 : 5.2);
                  callbacks.playSound('bang', 0.85);
                  callbacks.spawnParticles(monster.x, monster.y - 6, '#fb923c', 8, 96);
                  callbacks.spawnFloat(
                    monster.x,
                    monster.y - 28,
                    isThrust ? `PIERCE -${counterDmg}` : `-${counterDmg}`,
                    '#f97316',
                  );
                  callbacks.onDemonCounterHit?.(monster.x, monster.y, counterDmg);
                }
              }
            }

            // Also check if a stray Survivor is inside the Hell Demon's blade arc
            for (let si = 0; si < survCount; si++) {
              const sv = survivors[si];
              if (!sv.alive || !this.isInside(sv.x, sv.y)) continue;
              if (this.isPointInDemonStrikeZone(d, sv.x, sv.y, sv.radius * 0.7)) {
                if ((sv.dodgeIframeT ?? 0) > 0) continue;
                const sDmg = isThrust ? 26 : 20;
                sv.hp = Math.max(0, sv.hp - sDmg);
                sv.hitT = 0.25;
                callbacks.spawnParticles(sv.x, sv.y - 6, '#ef4444', 8, 95);
                callbacks.spawnFloat(sv.x, sv.y - 24, `-${sDmg}`, '#fb7185');
                if (sv.hp <= 0) {
                  callbacks.onSurvivorLavaDeath(sv);
                }
              }
            }
          }
        } else if (d.atkPhase === 'strike') {
          if (d.atkPhaseT <= 0) {
            d.atkPhase = 'recover';
            d.atkPhaseT = DEMON_RECOVER_DUR;
          }
        } else {
          if (d.atkPhaseT <= 0) {
            d.atkPhase = 'idle';
            d.atkPhaseT = 0;
            d.atkType = d.atkType === 'cleave' ? 'thrust' : 'cleave';
            d.strafeSign = d.strafeSign === 1 ? -1 : 1;
            d.perfectDodgedThisSwing = false;
          }
        }
        continue;
      }

      if (monster && monsterInHell) {
        const dx = monster.x - d.x;
        const dy = monster.y - d.y;
        const distSq = dx * dx + dy * dy;

        if (!d.aggro && distSq <= DEMON_AGGRO_RANGE * DEMON_AGGRO_RANGE) {
          d.aggro = true;
        }

        if (d.aggro) {
          const dist = Math.max(0.001, Math.sqrt(distSq));
          const targetAng = Math.atan2(dy, dx);
          let angDiff = targetAng - d.aimAngle;
          while (angDiff > Math.PI) angDiff -= TWO_PI;
          while (angDiff < -Math.PI) angDiff += TWO_PI;
          d.aimAngle += angDiff * Math.min(1, dt * 11);
          if (Math.abs(dx) > 1) d.facing = dx >= 0 ? 1 : -1;

          // Dynamic combat spacing: close in when ready, flank-strafe slightly during cooldown
          const desiredDist = d.atkCd > 0.25 ? monster.radius + d.radius + 30 : monster.radius + d.radius + 14;
          const nx = dx / dist;
          const ny = dy / dist;
          let mx = 0;
          let my = 0;
          if (dist > desiredDist + 4) {
            mx += nx * DEMON_MOVE_SPEED;
            my += ny * DEMON_MOVE_SPEED;
          } else if (dist < desiredDist - 10) {
            mx -= nx * DEMON_MOVE_SPEED * 0.48;
            my -= ny * DEMON_MOVE_SPEED * 0.48;
          }
          if (d.atkCd > 0.15) {
            // Subtle tactical circling around prey
            mx += -ny * d.strafeSign * DEMON_MOVE_SPEED * 0.44;
            my += nx * d.strafeSign * DEMON_MOVE_SPEED * 0.44;
          }
          if (mx !== 0 || my !== 0) {
            const mMag = Math.hypot(mx, my);
            const capped = Math.min(DEMON_MOVE_SPEED, mMag);
            d.x += (mx / mMag) * capped * dt;
            d.y += (my / mMag) * capped * dt;
            this.clampDemonToHell(d);
          }

          // Initiate readable sword Wind-Up Telegraph when in weapon reach!
          const triggerRange = d.atkType === 'thrust' ? 68 : 54;
          if (dist <= triggerRange && d.atkCd <= 0) {
            d.atkPhase = 'windup';
            d.atkWindupDur = d.atkType === 'thrust' ? DEMON_THRUST_WINDUP : DEMON_CLEAVE_WINDUP;
            d.atkPhaseT = d.atkWindupDur;
            d.atkHeading = targetAng;
            d.aimAngle = targetAng;
            d.perfectDodgedThisSwing = false;
            callbacks.playSound('swordWindup', 0.85);
          }
          continue;
        }
      } else {
        d.aggro = false;
      }

      // Calm geometric patrol orbit around home anchor when not engaged
      const targetX = d.homeX + Math.cos(d.patrolPhase * 0.9) * DEMON_PATROL_RADIUS;
      const targetY = d.homeY + Math.sin(d.patrolPhase * 1.15) * (DEMON_PATROL_RADIUS * 0.7);
      const pdx = targetX - d.x;
      const pdy = targetY - d.y;
      const pDist = Math.hypot(pdx, pdy);
      if (pDist > 1.5) {
        const pStep = Math.min(pDist, 34 * dt);
        d.x += (pdx / pDist) * pStep;
        d.y += (pdy / pDist) * pStep;
        if (Math.abs(pdx) > 0.5) d.facing = pdx >= 0 ? 1 : -1;
        d.aimAngle = Math.atan2(pdy, pdx);
        this.clampDemonToHell(d);
      }
    }

    // Apply Monster passive regen after combat checks so a Demon counter-hit immediately pauses regen
    if (monster && monsterInHell && monster.hp > 0 && this.monsterCombatTimer <= 0 && monster.hp < monster.maxHp) {
      this.isMonsterRegening = true;
      monster.hp = Math.min(monster.maxHp, monster.hp + monster.maxHp * HELL_ZONE_MONSTER_REGEN_PCT * dt);
      this.monsterRegenVfxTimer -= dt;
      if (this.monsterRegenVfxTimer <= 0) {
        this.monsterRegenVfxTimer = 0.45;
        callbacks.spawnParticles(monster.x, monster.y - 4, '#f43f5e', 2, 34);
      }
    } else {
      this.isMonsterRegening = false;
      this.monsterRegenVfxTimer = 0;
    }

    // 5. Update Blood Crystal pickups (scatter damping & Monster loot collection)
    const crystalDamp = Math.exp(-7 * dt);
    for (let i = 0; i < this._bloodCrystals.length; i++) {
      const c = this._bloodCrystals[i];
      if (!c.active) continue;

      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= crystalDamp;
      c.vy *= crystalDamp;

      if (c.x < bMinX + 14) c.x = bMinX + 14;
      else if (c.x > bMaxX - 14) c.x = bMaxX - 14;
      if (c.y < bMinY + 14) c.y = bMinY + 14;
      else if (c.y > bMaxY - 14) c.y = bMaxY - 14;

      if (c.collectDelay > 0) {
        c.collectDelay = Math.max(0, c.collectDelay - dt);
        continue;
      }

      if (monster && monster.hp > 0) {
        const dx = monster.x - c.x;
        const dy = monster.y - c.y;
        const collectR = monster.radius + CRYSTAL_PICKUP_RANGE_PAD;
        if (dx * dx + dy * dy <= collectR * collectR) {
          c.active = false;
          this.collectedBloodCrystals += 1;
          callbacks.playSound('cash', 0.85);
          callbacks.spawnParticles(c.x, c.y, '#f43f5e', 10, 95);
          callbacks.spawnFloat(c.x, c.y - 20, '+1 BLOOD CRYSTAL', '#fb7185');
          callbacks.onBloodCrystalCollected(this.collectedBloodCrystals, c.x, c.y);
        }
      }
    }
  }

  /**
   * Renders the Hell Zone lava/ember floor primitives (or optional tiled texture hook).
   * Strictly zero per-frame allocations (no gradients, shadows, or dynamic strings).
   */
  renderFloor(ctx: CanvasRenderingContext2D, f: HellZoneFrustum, time: number): void {
    const b = this.bounds;
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    if (f.maxX < b.minX || f.minX > b.maxX || f.maxY < b.minY || f.minY > b.maxY) {
      return;
    }

    // Base charred basalt cavern floor (or optional tiled art texture when configured)
    const pattern = this.getOptionalTilePattern(ctx);
    ctx.fillStyle = pattern ?? '#19080b';
    ctx.fillRect(b.minX, b.minY, w, h);

    // Subtle volcanic stone grid lines
    ctx.strokeStyle = '#311015';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = b.minX + 80; gx < b.maxX; gx += 80) {
      ctx.moveTo(gx, b.minY);
      ctx.lineTo(gx, b.maxY);
    }
    for (let gy = b.minY + 80; gy < b.maxY; gy += 80) {
      ctx.moveTo(b.minX, gy);
      ctx.lineTo(b.maxX, gy);
    }
    ctx.stroke();

    // Geometric magma pools & pulsing lava cores
    for (let i = 0; i < LAVA_POOLS.length; i++) {
      const p = LAVA_POOLS[i];
      if (f.maxX < p.x || f.minX > p.x + p.w || f.maxY < p.y || f.minY > p.y + p.h) {
        continue;
      }
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + p.phase);

      // Outer crimson crust glow
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(p.x, p.y, p.w, p.h);

      // Mid molten lava layer
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(p.x + 6, p.y + 6, p.w - 12, p.h - 12);

      // Hot inner ember vein
      ctx.globalAlpha = 0.55 + pulse * 0.35;
      ctx.fillStyle = '#f97316';
      ctx.fillRect(p.x + 14, p.y + 14, p.w - 28, p.h - 28);

      // Bright yellow-amber molten core strip
      ctx.globalAlpha = 0.35 + pulse * 0.4;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(p.x + 24, p.y + p.h * 0.5 - 4, p.w - 48, 8);
    }
    ctx.globalAlpha = 1;

    // Outer Hell Zone perimeter rim
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.minX + 1, b.minY + 1, w - 2, h - 2);

    // Southern Castle Hell Gate threshold line & label
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.gateX - b.gateHalfW, b.gateY);
    ctx.lineTo(b.gateX + b.gateHalfW, b.gateY);
    ctx.stroke();

    ctx.fillStyle = '#fb923c';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HELL ZONE', b.gateX, b.gateY + 16);

    // Rising pre-allocated geometric embers
    for (let i = 0; i < this._embers.length; i++) {
      const e = this._embers[i];
      if (e.x < f.minX || e.x > f.maxX || e.y < f.minY || e.y > f.maxY) continue;
      ctx.globalAlpha = Math.max(0.15, Math.min(0.9, e.life / e.maxLife));
      ctx.fillStyle = e.hot ? '#fde047' : '#f97316';
      ctx.fillRect(e.x, e.y, e.size, e.size);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  /**
   * Renders Hell Demons, respawn altars, Blood Crystal pickups, and Monster Hell-regen aura.
   * Strictly zero per-frame allocations.
   */
  renderEntities(
    ctx: CanvasRenderingContext2D,
    f: HellZoneFrustum,
    time: number,
    monster: Monster | null,
  ): void {
    const b = this.bounds;
    if (f.maxX < b.minX - 40 || f.minX > b.maxX + 40 || f.maxY < b.minY - 40 || f.minY > b.maxY + 40) {
      return;
    }

    const pulse = 0.5 + 0.5 * Math.sin(time * 7.5);
    ctx.textAlign = 'center';

    // 1. Blood Crystal geometric pickups
    for (let i = 0; i < this._bloodCrystals.length; i++) {
      const c = this._bloodCrystals[i];
      if (!c.active) continue;
      if (c.x + 22 < f.minX || c.x - 22 > f.maxX || c.y + 22 < f.minY || c.y - 22 > f.maxY) {
        continue;
      }

      const bob = Math.sin(time * 5.8 + c.pulseSeed) * 2;
      const cy = c.y + bob;
      const halo = 11 + pulse * 3;

      // Outer crimson diamond halo
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c.x, cy - halo);
      ctx.lineTo(c.x + halo * 0.78, cy);
      ctx.lineTo(c.x, cy + halo);
      ctx.lineTo(c.x - halo * 0.78, cy);
      ctx.closePath();
      ctx.stroke();

      // Inner faceted crimson crystal body
      ctx.fillStyle = '#e11d48';
      ctx.strokeStyle = '#ffe4e6';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(c.x, cy - 8.5);
      ctx.lineTo(c.x + 6, cy - 1.5);
      ctx.lineTo(c.x + 4, cy + 7.5);
      ctx.lineTo(c.x, cy + 9.5);
      ctx.lineTo(c.x - 4, cy + 7.5);
      ctx.lineTo(c.x - 6, cy - 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Specular top highlight facet
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.moveTo(c.x, cy - 7);
      ctx.lineTo(c.x + 3.2, cy - 1.5);
      ctx.lineTo(c.x, cy + 1);
      ctx.lineTo(c.x - 3.2, cy - 1.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fecdd3';
      ctx.font = 'bold 8px monospace';
      ctx.fillText('CRYSTAL', c.x, cy - halo - 3);
    }

    // 2. Hell Demons: ground sword telegraphs + procedural top-down horned swordsmen
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive) {
        if (d.homeX + 20 < f.minX || d.homeX - 20 > f.maxX || d.homeY + 20 < f.minY || d.homeY - 20 > f.maxY) {
          continue;
        }
        const progress = 1 - Math.max(0, Math.min(1, d.respawnTimer / HELL_DEMON_RESPAWN_SEC));
        ctx.strokeStyle = '#7f1d1d';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(d.homeX, d.homeY, 12, 0, TWO_PI);
        ctx.stroke();
        ctx.strokeStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(d.homeX, d.homeY, 12, -1.5708, -1.5708 + progress * TWO_PI);
        ctx.stroke();
        continue;
      }

      const dx = d.x + d.lungeX;
      const dy = d.y + d.lungeY;
      const r = d.radius;
      if (dx + 86 < f.minX || dx - 86 > f.maxX || dy + 86 < f.minY || dy - 86 > f.maxY) {
        continue;
      }

      // 2a. Unmistakable Ground Danger Telegraph during Wind-Up (Cleave Cone or Thrust Lane)
      if (d.atkPhase === 'windup') {
        const wDur = Math.max(0.05, d.atkWindupDur);
        const fill = Math.max(0, Math.min(1, 1 - d.atkPhaseT / wDur));
        const imminent = fill >= 0.72;
        const flash = imminent ? 0.6 + 0.4 * Math.sin(time * 42) : 0;

        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.atkHeading);

        if (d.atkType === 'cleave') {
          // Outer danger arc boundary
          ctx.fillStyle = imminent ? 'rgba(239, 68, 68, 0.16)' : 'rgba(249, 115, 22, 0.11)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, DEMON_CLEAVE_RADIUS, -DEMON_CLEAVE_HALF_ARC, DEMON_CLEAVE_HALF_ARC);
          ctx.closePath();
          ctx.fill();

          // Progressive inner fill wave expanding outward to 100% right at impact
          ctx.fillStyle = imminent
            ? 'rgba(254, 240, 138, 0.36)'
            : 'rgba(249, 115, 22, 0.28)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(
            0,
            0,
            10 + (DEMON_CLEAVE_RADIUS - 10) * fill,
            -DEMON_CLEAVE_HALF_ARC,
            DEMON_CLEAVE_HALF_ARC,
          );
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = imminent && flash > 0.65 ? '#fef08a' : '#fb923c';
          ctx.lineWidth = imminent ? 2.2 : 1.5;
          ctx.setLineDash(imminent ? DASH_EMPTY : DASH_TELEGRAPH);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, DEMON_CLEAVE_RADIUS, -DEMON_CLEAVE_HALF_ARC, DEMON_CLEAVE_HALF_ARC);
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash(DASH_EMPTY);
        } else {
          // Piercing Thrust danger lane
          const hw = DEMON_THRUST_HALF_W;
          const len = DEMON_THRUST_LENGTH;
          ctx.fillStyle = imminent ? 'rgba(239, 68, 68, 0.18)' : 'rgba(249, 115, 22, 0.12)';
          ctx.fillRect(0, -hw, len, hw * 2);

          // Progressive forward thrust fill bar
          ctx.fillStyle = imminent
            ? 'rgba(254, 240, 138, 0.4)'
            : 'rgba(251, 146, 60, 0.3)';
          ctx.fillRect(0, -hw + 2, len * fill, (hw - 2) * 2);

          // Arrowhead indicator at tip of thrust corridor
          ctx.strokeStyle = imminent && flash > 0.65 ? '#ffffff' : '#f97316';
          ctx.lineWidth = imminent ? 2.2 : 1.5;
          ctx.strokeRect(0, -hw, len, hw * 2);
          ctx.beginPath();
          ctx.moveTo(len - 10, -hw * 0.65);
          ctx.lineTo(len + 4, 0);
          ctx.lineTo(len - 10, hw * 0.65);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2b. Procedural Top-Down Horned Hell Swordsman (rotated along aimAngle)
      const isHit = d.hitT > 0;
      const isWindup = d.atkPhase === 'windup';
      const isStrike = d.atkPhase === 'strike';
      const wProg = isWindup ? Math.max(0, Math.min(1, 1 - d.atkPhaseT / Math.max(0.05, d.atkWindupDur))) : 0;
      const walkBob = Math.sin(d.patrolPhase * 7.5) * 1.4;

      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(d.aimAngle);

      // Subtle aggro magma ring
      if (d.aggro) {
        ctx.strokeStyle = isWindup ? '#fde047' : '#f97316';
        ctx.lineWidth = isWindup ? 2.0 : 1.3;
        ctx.globalAlpha = isWindup ? 0.85 : 0.45 + pulse * 0.25;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4 + pulse * 2.5, 0, TWO_PI);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(-1, 3, r + 2, r * 0.82, 0, 0, TWO_PI);
      ctx.fill();

      // Broad spiked obsidian/crimson demon shoulders
      const bodyShiftX = isWindup ? -4 * wProg : isStrike ? 4 : 0;
      ctx.fillStyle = isHit ? '#ffffff' : '#7f1d1d';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(bodyShiftX - 1, walkBob * 0.25, r * 0.78, r * 1.08, 0, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      // Jagged shoulder pauldrons
      ctx.fillStyle = isHit ? '#fecaca' : '#290b0e';
      ctx.beginPath();
      ctx.moveTo(bodyShiftX - 4, -r * 0.82);
      ctx.lineTo(bodyShiftX - 11, -r * 1.25);
      ctx.lineTo(bodyShiftX + 4, -r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bodyShiftX - 4, r * 0.82);
      ctx.lineTo(bodyShiftX - 11, r * 1.25);
      ctx.lineTo(bodyShiftX + 4, r * 0.95);
      ctx.closePath();
      ctx.fill();

      // Weapon Arm + Menacing Infernal Greatsword (animated per windup / strike / idle!)
      let swordAng = 0.36;
      let swordPivotX = bodyShiftX + 6;
      let swordPivotY = r * 0.72;
      if (isWindup) {
        if (d.atkType === 'cleave') {
          // Pull sword dramatically back over right shoulder
          swordAng = 0.45 + wProg * 1.48;
          swordPivotX = bodyShiftX + 2 - wProg * 5;
          swordPivotY = r * 0.82 + wProg * 3;
        } else {
          // Draw blade straight back along hip for piercing thrust
          swordAng = 0.05;
          swordPivotX = bodyShiftX - 2 - wProg * 10;
          swordPivotY = r * 0.56;
        }
      } else if (isStrike) {
        if (d.atkType === 'cleave') {
          // Swept all the way across front arc!
          swordAng = -1.42;
          swordPivotX = bodyShiftX + 10;
          swordPivotY = -r * 0.42;
        } else {
          // Full forward lunge thrust!
          swordAng = 0;
          swordPivotX = bodyShiftX + 16;
          swordPivotY = r * 0.16;
        }
      } else {
        swordAng = 0.38 + Math.sin(d.patrolPhase * 3.8) * 0.09;
      }

      ctx.save();
      ctx.translate(swordPivotX, swordPivotY);
      ctx.rotate(swordAng);

      // Fiery blade aura glow when winding up or striking
      if (isWindup || isStrike || d.swordTrailT > 0) {
        ctx.fillStyle = isWindup && wProg > 0.72 ? 'rgba(254, 240, 138, 0.52)' : 'rgba(249, 115, 22, 0.38)';
        ctx.beginPath();
        ctx.moveTo(4, -5.5);
        ctx.lineTo(31, -2.5);
        ctx.lineTo(37, 0);
        ctx.lineTo(31, 2.5);
        ctx.lineTo(4, 5.5);
        ctx.closePath();
        ctx.fill();
      }

      // Grip pommel & demonic crossguard
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(-7, -1.6, 8, 3.2);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, -6.5, 3.4, 13);

      // Tapered obsidian greatsword blade
      ctx.fillStyle = isHit ? '#ffffff' : '#334155';
      ctx.strokeStyle = isWindup && wProg > 0.72 ? '#fef08a' : '#fb923c';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(3, -3.4);
      ctx.lineTo(27, -2.1);
      ctx.lineTo(35, 0);
      ctx.lineTo(27, 2.1);
      ctx.lineTo(3, 3.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Molten glowing fuller vein down the center of the blade
      ctx.strokeStyle = isWindup && wProg > 0.7 ? '#ffffff' : '#fde047';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(29, 0);
      ctx.stroke();

      // Gripping armored gauntlet
      ctx.fillStyle = isHit ? '#ffffff' : '#991b1b';
      ctx.beginPath();
      ctx.arc(-2, 0, 3.5, 0, TWO_PI);
      ctx.fill();
      ctx.restore();

      // Off-hand claw/guard arm
      ctx.fillStyle = isHit ? '#ffffff' : '#991b1b';
      ctx.beginPath();
      ctx.arc(bodyShiftX + 7, -r * 0.65, 3.4, 0, TWO_PI);
      ctx.fill();

      // Horned Demon Cranium
      ctx.fillStyle = isHit ? '#ffffff' : '#450a0a';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(bodyShiftX + 3, 0, r * 0.56, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      // Curved twin horns sweeping forward-outward
      ctx.fillStyle = isHit ? '#fecaca' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(bodyShiftX + 1, -r * 0.42);
      ctx.lineTo(bodyShiftX + 10, -r * 0.92);
      ctx.lineTo(bodyShiftX + 6, -r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bodyShiftX + 1, r * 0.42);
      ctx.lineTo(bodyShiftX + 10, r * 0.92);
      ctx.lineTo(bodyShiftX + 6, r * 0.28);
      ctx.closePath();
      ctx.fill();

      // Blazing yellow eyes (flare bright white right before sword impact!)
      ctx.fillStyle = isWindup && wProg > 0.7 ? '#ffffff' : '#fde047';
      ctx.beginPath();
      ctx.arc(bodyShiftX + 7, -3.2, 1.9, 0, TWO_PI);
      ctx.arc(bodyShiftX + 7, 3.2, 1.9, 0, TWO_PI);
      ctx.fill();

      ctx.restore();

      // Crisp HP bar above Demon
      const ratio = Math.max(0, Math.min(1, d.hp / Math.max(1, d.maxHp)));
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(dx - 15, dy - r - 14, 30, 3.5);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(dx - 15, dy - r - 14, 30 * ratio, 3.5);
    }

    // 3. Monster Hell-Zone passive regen ring
    if (this.isMonsterRegening && monster && monster.hp > 0) {
      const rr = monster.radius * 1.45 + pulse * 5;
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(monster.x, monster.y, rr, 0, 6.283185);
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('HELL REGEN', monster.x, monster.y + rr + 10);
    }

    ctx.lineWidth = 1;
  }

  /**
   * Renders Hell Zone strip, gate, active Demons, and Blood Crystals on the minimap.
   */
  renderMinimap(
    mCtx: CanvasRenderingContext2D,
    mx: (wx: number) => number,
    my: (wy: number) => number,
    sx: number,
    sy: number,
  ): void {
    const b = this.bounds;
    mCtx.fillStyle = '#2a0b0e';
    mCtx.fillRect(mx(b.minX), my(b.minY), (b.maxX - b.minX) * sx, (b.maxY - b.minY) * sy);

    mCtx.fillStyle = '#f97316';
    mCtx.fillRect(mx(b.gateX - b.gateHalfW), my(b.gateY), b.gateHalfW * 2 * sx, 2);

    mCtx.fillStyle = '#fb923c';
    for (let i = 0; i < this._demons.length; i++) {
      const d = this._demons[i];
      if (!d.alive) continue;
      mCtx.fillRect(mx(d.x) - 1.5, my(d.y) - 1.5, 3, 3);
    }

    mCtx.fillStyle = '#f43f5e';
    for (let i = 0; i < this._bloodCrystals.length; i++) {
      const c = this._bloodCrystals[i];
      if (!c.active) continue;
      mCtx.fillRect(mx(c.x) - 1.5, my(c.y) - 1.5, 3, 3);
    }
  }

  private computeDemonMaxHp(monsterDmg?: number): number {
    if (typeof monsterDmg === 'number' && Number.isFinite(monsterDmg) && monsterDmg > 0) {
      return Math.max(HELL_DEMON_BASE_HP, Math.round(monsterDmg * 4));
    }
    return HELL_DEMON_BASE_HP;
  }

  private clampDemonToHell(d: HellDemon): void {
    const pad = d.radius + 8;
    const minX = this.bounds.minX + pad;
    const maxX = this.bounds.maxX - pad;
    const minY = this.bounds.minY + pad;
    const maxY = this.bounds.maxY - pad;
    if (d.x < minX) d.x = minX;
    else if (d.x > maxX) d.x = maxX;
    if (d.y < minY) d.y = minY;
    else if (d.y > maxY) d.y = maxY;
  }

  private spawnBloodCrystal(x: number, y: number): void {
    for (let i = 0; i < this._bloodCrystals.length; i++) {
      const c = this._bloodCrystals[i];
      if (c.active) continue;
      const ang = this.rng() * 6.283185;
      const spd = 48 + this.rng() * 34;
      c.active = true;
      c.x = x;
      c.y = y;
      c.vx = Math.cos(ang) * spd;
      c.vy = Math.sin(ang) * spd;
      c.collectDelay = 0.22;
      return;
    }
  }

  private getOptionalTilePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    const path = this.config.tileTexturePath;
    if (!path) return null;
    if (this.tilePattern && this.tileImageLoadedPath === path) {
      return this.tilePattern;
    }
    if (typeof Image === 'undefined') return null;
    if (!this.tileImage || this.tileImageLoadedPath !== path) {
      this.tileImageLoadedPath = path;
      this.tilePattern = null;
      const img = new Image();
      img.src = path;
      this.tileImage = img;
    }
    if (this.tileImage.complete && this.tileImage.naturalWidth > 0) {
      this.tilePattern = ctx.createPattern(this.tileImage, 'repeat');
      return this.tilePattern;
    }
    return null;
  }
}
