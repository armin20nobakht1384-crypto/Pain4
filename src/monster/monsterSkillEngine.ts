import {
  getMonsterLevelProgress,
  getMonsterRarityUpgradeBonus,
  getMonsterSkillSlotCap,
  monsterProgressionService,
  type MonsterLevelProgress,
  type MonsterMatchXpInput,
  type MonsterProgressionState,
} from './monsterProgression';
import {
  MONSTER_SKILLS,
  getMonsterSkillById,
  type MonsterSkillDefinition,
  type MonsterSkillId,
  type MonsterSkillTier,
} from './monsterSkills';
import type { Monster, Room } from '../game/types';

export type DraftableSkillTier = Exclude<MonsterSkillTier, 'base'>;

export interface MonsterSkillDraftOffer {
  readonly triggerLevel: 2 | 4 | 6 | 8;
  readonly baseTier: DraftableSkillTier;
  readonly options: readonly MonsterSkillId[];
  readonly requiresReplace: boolean;
}

export interface SummonedAlliedDemon {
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
}

export interface MonsterSkillActionResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly requiresReplace?: boolean;
  readonly skillId?: MonsterSkillId;
  readonly replacedSkillId?: MonsterSkillId;
  readonly crystalCost?: number;
  readonly crystalsRemaining?: number;
  readonly healedAmount?: number;
  readonly cooldownSec?: number;
}

export interface MonsterMatchNightmareXpAward {
  readonly xpEarned: number;
  readonly before: MonsterLevelProgress;
  readonly after: MonsterLevelProgress;
  readonly state: MonsterProgressionState;
}

export interface MonsterSkillEngineCallbacks {
  moveMonsterWithCollision: (dx: number, dy: number) => void;
  moveActorWithCollision: (
    actor: { id: string | number; x: number; y: number; radius: number },
    dx: number,
    dy: number,
  ) => void;
  onDoorDamaged: (room: Room, dmg: number, sourceLabel: string) => void;
  spawnParticles: (x: number, y: number, col: string, count: number, speed: number) => void;
  spawnFloat: (x: number, y: number, text: string, col: string) => void;
  addShockwave: (x: number, y: number, maxR: number, col: string) => void;
  playSound: (sound: 'bang' | 'breach' | 'roar' | 'cash' | 'click', intensity?: number) => void;
  addShake: (amount: number) => void;
  onEventFeed?: (text: string, tone: 'danger' | 'warn' | 'info') => void;
  onBanner?: (text: string, tone: 'prep' | 'night' | 'day' | '') => void;
}

export const BASE_MONSTER_SKILL_IDS: readonly MonsterSkillId[] = [
  'shadow_dash',
  'blood_frenzy',
] as const;

export const DRAFT_MILESTONE_LEVELS: readonly (2 | 4 | 6 | 8)[] = [2, 4, 6, 8] as const;

export const BLOOD_CRYSTAL_HEAL_COST = 1;
export const BLOOD_CRYSTAL_HEAL_PCT = 0.3; // 30% max HP
export const BLOOD_CRYSTAL_HEAL_COOLDOWN_SEC = 8.0; // 8s CD

const ALLIED_DEMON_POOL_SIZE = 4;
const ALLIED_DEMON_MAX_HP = 180;
const ALLIED_DEMON_DOOR_DMG = 22;
const ALLIED_DEMON_ATK_CD = 1.12;
const ALLIED_DEMON_SPEED = 108;

const COMMON_SKILL_IDS: readonly MonsterSkillId[] = [
  'thick_hide',
  'razor_claws',
  'forest_stalker',
  'infernal_feast',
];

const RARE_SKILL_IDS: readonly MonsterSkillId[] = [
  'stone_skin',
  'vampiric_claws',
  'crushing_blow',
  'cursed_aura',
  'king_of_night',
];

const LEGENDARY_SKILL_IDS: readonly MonsterSkillId[] = [
  'hellfire_emp',
  'summon_demons',
];

const BASE_COMMON_TO_RARE_UPGRADE = 0.05;
const BASE_RARE_TO_LEGENDARY_UPGRADE = 0.1;

function getTierPool(tier: DraftableSkillTier): readonly MonsterSkillId[] {
  if (tier === 'common') return COMMON_SKILL_IDS;
  if (tier === 'rare') return RARE_SKILL_IDS;
  return LEGENDARY_SKILL_IDS;
}

/**
 * Core Monster In-Match Skill, Draft, Blood Crystal Action, and Post-Match Nightmare XP Engine.
 * Pre-allocates cooldown records and allied demon pools for zero per-frame allocations at 60 FPS.
 */
export class MonsterSkillEngine {
  readonly baseSkills: readonly MonsterSkillId[] = BASE_MONSTER_SKILL_IDS;
  readonly slottedSkills: MonsterSkillId[] = [];
  readonly alliedDemons: readonly SummonedAlliedDemon[];

  /** Menu-locked slot cap (2..5); locked at match start and never grows mid-match. */
  slotCap: 2 | 3 | 4 | 5 = 2;
  /** Menu-level rarity upgrade bonus percentage (0 | 15 | 30 | 45). */
  rarityUpgradeBonusPct: 0 | 15 | 30 | 45 = 0;
  /** Menu level snapshotted at match start (1..10). */
  menuLevel = 1;

  /** Spendable in-match Blood Crystal balance. */
  bloodCrystals = 0;
  /** Cooldown remaining on the 1-Crystal 30% Instant Combat Heal (8s CD). */
  bloodCrystalHealCd = 0;

  /** Global map blackout timer set by `king_of_night` (6.0s duration, 24s CD). */
  mapBlackoutTimer = 0;
  /** Remaining duration of active `shadow_dash` burst. */
  shadowDashTimer = 0;
  /** Remaining duration of active `blood_frenzy` rampage. */
  bloodFrenzyTimer = 0;

  /** Current pending 2-card level-up draft offer (if any). */
  activeDraft: MonsterSkillDraftOffer | null = null;
  /** Post-match Nightmare XP award summary (set once on match end). */
  lastMatchXpAward: MonsterMatchNightmareXpAward | null = null;

  private readonly _alliedDemons: SummonedAlliedDemon[];
  private readonly cooldowns: Record<MonsterSkillId, number>;
  private readonly pendingDraftLevels: Array<2 | 4 | 6 | 8> = [];
  private readonly triggeredDraftLevels = new Set<number>();
  private thickHideApplied = false;
  private matchXpAwarded = false;
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;

    this.cooldowns = {
      shadow_dash: 0,
      blood_frenzy: 0,
      thick_hide: 0,
      razor_claws: 0,
      forest_stalker: 0,
      infernal_feast: 0,
      stone_skin: 0,
      vampiric_claws: 0,
      crushing_blow: 0,
      cursed_aura: 0,
      king_of_night: 0,
      hellfire_emp: 0,
      summon_demons: 0,
    };

    this._alliedDemons = new Array<SummonedAlliedDemon>(ALLIED_DEMON_POOL_SIZE);
    for (let i = 0; i < ALLIED_DEMON_POOL_SIZE; i++) {
      this._alliedDemons[i] = {
        id: i + 1,
        active: false,
        x: 0,
        y: 0,
        radius: 13,
        hp: ALLIED_DEMON_MAX_HP,
        maxHp: ALLIED_DEMON_MAX_HP,
        dmg: ALLIED_DEMON_DOOR_DMG,
        speed: ALLIED_DEMON_SPEED,
        atkCd: 0,
        remainingSec: 0,
        targetRoomId: null,
        hitT: 0,
      };
    }
    this.alliedDemons = this._alliedDemons;
  }

  setRng(rng: () => number): void {
    this.rng = rng;
  }

  /**
   * Initializes/resets match state and snapshots the Monster's Menu Level slot cap & rarity bonus.
   * Slot cap is strictly locked for the entire match and never grows mid-match.
   */
  resetForMatch(overrideMenuLevel?: number): void {
    const progress = getMonsterLevelProgress(monsterProgressionService.getState().nightmareXp);
    const resolvedLv =
      typeof overrideMenuLevel === 'number' && Number.isFinite(overrideMenuLevel)
        ? Math.max(1, Math.min(10, Math.floor(overrideMenuLevel)))
        : progress.level;

    this.menuLevel = resolvedLv;
    this.slotCap = getMonsterSkillSlotCap(resolvedLv);
    this.rarityUpgradeBonusPct = getMonsterRarityUpgradeBonus(resolvedLv);

    this.slottedSkills.length = 0;
    this.pendingDraftLevels.length = 0;
    this.triggeredDraftLevels.clear();
    this.activeDraft = null;
    this.bloodCrystals = 0;
    this.bloodCrystalHealCd = 0;
    this.mapBlackoutTimer = 0;
    this.shadowDashTimer = 0;
    this.bloodFrenzyTimer = 0;
    this.thickHideApplied = false;
    this.matchXpAwarded = false;
    this.lastMatchXpAward = null;

    const keys = Object.keys(this.cooldowns) as MonsterSkillId[];
    for (let i = 0; i < keys.length; i++) {
      this.cooldowns[keys[i]] = 0;
    }

    for (let i = 0; i < this._alliedDemons.length; i++) {
      const d = this._alliedDemons[i];
      d.active = false;
      d.remainingSec = 0;
      d.targetRoomId = null;
      d.hitT = 0;
      d.atkCd = 0;
    }
  }

  // ============================================================================
  // Skill Ownership & Passive Modifiers
  // ============================================================================

  hasSkill(skillId: string): boolean {
    if (skillId === 'shadow_dash' || skillId === 'blood_frenzy') return true;
    for (let i = 0; i < this.slottedSkills.length; i++) {
      if (this.slottedSkills[i] === skillId) return true;
    }
    return false;
  }

  getSkillCooldown(skillId: MonsterSkillId): number {
    return this.cooldowns[skillId] ?? 0;
  }

  isSlotsFull(): boolean {
    return this.slottedSkills.length >= this.slotCap;
  }

  addBloodCrystals(amount: number): void {
    if (amount > 0 && Number.isFinite(amount)) {
      this.bloodCrystals += Math.floor(amount);
    }
  }

  /** `thick_hide`: +20% max HP multiplier. */
  getMaxHpMultiplier(): number {
    if (!this.hasSkill('thick_hide')) return 1;
    const pct = Number(MONSTER_SKILLS.thick_hide.params.maxHpBonusPct) || 0;
    return 1 + pct / 100;
  }

  /** `forest_stalker` (+15% outdoor speed) & `shadow_dash` (2.4x burst speed). */
  getMoveSpeedMultiplier(monsterY: number): number {
    let mult = 1;
    if (monsterY < 0 && this.hasSkill('forest_stalker')) {
      const pct = Number(MONSTER_SKILLS.forest_stalker.params.outdoorSpeedBonusPct) || 0;
      mult *= 1 + pct / 100;
    }
    if (this.shadowDashTimer > 0) {
      const burst = Number(MONSTER_SKILLS.shadow_dash.params.burstSpeedMult) || 2.4;
      mult *= burst;
    }
    return mult;
  }

  /** `blood_frenzy`: +45% attack speed (scales attack cooldown by 1 / 1.45). */
  getAttackCooldownMultiplier(): number {
    if (this.bloodFrenzyTimer <= 0) return 1;
    const bonusPct = Number(MONSTER_SKILLS.blood_frenzy.params.attackSpeedBonusPct) || 45;
    return 1 / (1 + bonusPct / 100);
  }

  /** `razor_claws` (+15% door dmg) & `crushing_blow` (25% chance for 2.5x door crit). */
  rollDoorStrike(baseDoorDmg: number): { dmg: number; isCrit: boolean } {
    let dmg = baseDoorDmg;
    if (this.hasSkill('razor_claws')) {
      const pct = Number(MONSTER_SKILLS.razor_claws.params.doorDmgBonusPct) || 0;
      dmg *= 1 + pct / 100;
    }
    let isCrit = false;
    if (this.hasSkill('crushing_blow')) {
      const chance = (Number(MONSTER_SKILLS.crushing_blow.params.doorCritChancePct) || 0) / 100;
      const mult = Number(MONSTER_SKILLS.crushing_blow.params.doorCritMultiplier) || 2.5;
      if (this.rng() < chance) {
        dmg *= mult;
        isCrit = true;
      }
    }
    return { dmg: Math.max(1, Math.round(dmg)), isCrit };
  }

  /** `vampiric_claws`: drain 15% of melee damage dealt back as health. */
  applyMeleeLifesteal(monster: Monster, meleeDmgDealt: number): number {
    if (!this.hasSkill('vampiric_claws') || meleeDmgDealt <= 0 || monster.hp <= 0) return 0;
    const pct = Number(MONSTER_SKILLS.vampiric_claws.params.lifestealPct) || 0;
    const heal = Math.max(1, Math.round((meleeDmgDealt * pct) / 100));
    const before = monster.hp;
    monster.hp = Math.min(monster.maxHp, monster.hp + heal);
    return monster.hp - before;
  }

  /** `stone_skin`: knockback immunity. */
  isKnockbackImmune(): boolean {
    return (
      this.hasSkill('stone_skin') &&
      Boolean(MONSTER_SKILLS.stone_skin.params.knockbackImmune)
    );
  }

  /** `stone_skin`: -20% damage from survivor firearms. */
  getFirearmDamageMultiplier(): number {
    if (!this.hasSkill('stone_skin')) return 1;
    const reductionPct = Number(MONSTER_SKILLS.stone_skin.params.gunDamageReductionPct) || 0;
    return Math.max(0, 1 - reductionPct / 100);
  }

  /** `cursed_aura`: slows nearby survivor door repairs within 220px by 50%. */
  getDoorRepairSpeedMultiplier(monster: Monster | null, doorX: number, doorY: number): number {
    if (!monster || monster.hp <= 0 || !this.hasSkill('cursed_aura')) return 1;
    const radius = Number(MONSTER_SKILLS.cursed_aura.params.auraRadiusPx) || 220;
    const dx = monster.x - doorX;
    const dy = monster.y - doorY;
    if (dx * dx + dy * dy <= radius * radius) {
      const reductionPct = Number(MONSTER_SKILLS.cursed_aura.params.repairSpeedReductionPct) || 50;
      return Math.max(0.1, 1 - reductionPct / 100);
    }
    return 1;
  }

  // ============================================================================
  // Active Skill Execution
  // ============================================================================

  /**
   * Executes any owned active skill in `MONSTER_SKILLS`:
   * `shadow_dash`, `blood_frenzy`, `king_of_night`, `hellfire_emp`, `summon_demons`.
   */
  activateSkill(
    skillId: MonsterSkillId,
    monster: Monster | null,
    rooms: readonly Room[],
    isPrepPhase: boolean,
    callbacks: MonsterSkillEngineCallbacks,
  ): MonsterSkillActionResult {
    if (!monster || monster.hp <= 0) {
      return { ok: false, reason: 'Monster is not active.' };
    }
    if (isPrepPhase) {
      return { ok: false, reason: 'Skills unlock when the hunt begins.' };
    }
    const def = getMonsterSkillById(skillId);
    if (!def || def.type !== 'active') {
      return { ok: false, reason: 'Skill is not an active ability.' };
    }
    if (!this.hasSkill(skillId)) {
      return { ok: false, reason: 'Skill is not equipped.' };
    }
    if (this.cooldowns[skillId] > 0) {
      return { ok: false, reason: `${def.name} is on cooldown.` };
    }

    if (skillId === 'shadow_dash') {
      const dur = Number(def.params.durationSec) || 0.28;
      const dashDist = Number(def.params.dashDistancePx) || 145;
      this.cooldowns.shadow_dash = def.cooldownSec;
      this.shadowDashTimer = dur;

      const mag = Math.hypot(monster.vx, monster.vy);
      const dirX = mag > 0.05 ? monster.vx / mag : monster.facing;
      const dirY = mag > 0.05 ? monster.vy / mag : 0;
      // Immediate dark surge step (~60% of dash distance, remaining distance covered by burstSpeedMult)
      callbacks.moveMonsterWithCollision(dirX * dashDist * 0.6, dirY * dashDist * 0.6);
      monster.afterimages.push({
        x: monster.x,
        y: monster.y,
        facing: monster.facing,
        a: 0.72,
      });
      callbacks.playSound('click', 0.9);
      callbacks.spawnParticles(monster.x, monster.y, '#c084fc', 10, 110);
      callbacks.spawnFloat(monster.x, monster.y - 34, 'SHADOW DASH!', '#c084fc');
      return { ok: true, skillId, cooldownSec: def.cooldownSec };
    }

    if (skillId === 'blood_frenzy') {
      const dur = Number(def.params.durationSec) || 4;
      this.cooldowns.blood_frenzy = def.cooldownSec;
      this.bloodFrenzyTimer = dur;
      callbacks.playSound('roar', 0.85);
      callbacks.addShake(5.5);
      callbacks.spawnParticles(monster.x, monster.y - 10, '#f43f5e', 12, 100);
      callbacks.spawnFloat(monster.x, monster.y - 34, 'BLOOD FRENZY +45% ASPD!', '#fb7185');
      return { ok: true, skillId, cooldownSec: def.cooldownSec };
    }

    if (skillId === 'king_of_night') {
      const dur = Number(def.params.durationSec) || 6.0;
      this.cooldowns.king_of_night = def.cooldownSec;
      this.mapBlackoutTimer = dur;
      monster.blackoutT = Math.max(monster.blackoutT, dur);
      monster.roarT = Math.max(monster.roarT, 0.45);
      callbacks.playSound('roar', 1.0);
      callbacks.addShake(7.5);
      callbacks.addShockwave(monster.x, monster.y, 240, '#7c3aed');
      callbacks.spawnParticles(monster.x, monster.y, '#7c3aed', 14, 115);
      callbacks.spawnFloat(monster.x, monster.y - 38, 'KING OF NIGHT! 6s', '#c084fc');
      callbacks.onBanner?.('KING OF NIGHT — MAP PLUNGED IN DARKNESS!', 'night');
      callbacks.onEventFeed?.(`${monster.name} cast KING OF NIGHT (6s blackout)!`, 'danger');
      return { ok: true, skillId, cooldownSec: def.cooldownSec };
    }

    if (skillId === 'hellfire_emp') {
      const disableSec = Number(def.params.turretDisableSec) || 4;
      const dmgPct = (Number(def.params.nearestDoorMaxHpDmgPct) || 20) / 100;
      const radius = Number(def.params.radiusPx) || 240;
      const radiusSq = radius * radius;

      this.cooldowns.hellfire_emp = def.cooldownSec;
      monster.roarT = Math.max(monster.roarT, 0.4);

      // 1. Disable turrets within radius for 4s
      let turretsDisabled = 0;
      for (let ri = 0; ri < rooms.length; ri++) {
        const rm = rooms[ri];
        for (let si = 0; si < rm.slots.length; si++) {
          const sl = rm.slots[si];
          const b = sl.building;
          if (!b || b.kind !== 'turret') continue;
          const dx = sl.x - monster.x;
          const dy = sl.y - monster.y;
          if (dx * dx + dy * dy <= radiusSq) {
            b.stun = Math.max(b.stun, disableSec);
            turretsDisabled++;
            callbacks.spawnParticles(sl.x, sl.y, '#fb923c', 5, 72);
          }
        }
      }

      // 2. Blast nearest intact room door for 20% max HP
      const nearestRoom = this.findNearestIntactDoorRoom(monster.x, monster.y, rooms);
      if (nearestRoom) {
        const blastDmg = Math.max(1, Math.round(nearestRoom.doorMaxHp * dmgPct));
        callbacks.onDoorDamaged(nearestRoom, blastDmg, 'HELLFIRE EMP');
      }

      callbacks.playSound('breach', 0.9);
      callbacks.addShake(9.5);
      callbacks.addShockwave(monster.x, monster.y, radius, '#f97316');
      callbacks.spawnParticles(monster.x, monster.y, '#f97316', 14, 130);
      callbacks.spawnFloat(
        monster.x,
        monster.y - 38,
        turretsDisabled > 0 ? `HELLFIRE EMP (${turretsDisabled} STUNNED)!` : 'HELLFIRE EMP!',
        '#fb923c',
      );
      callbacks.onEventFeed?.(`${monster.name} unleashed HELLFIRE EMP!`, 'danger');
      return { ok: true, skillId, cooldownSec: def.cooldownSec };
    }

    if (skillId === 'summon_demons') {
      const count = Math.min(ALLIED_DEMON_POOL_SIZE, Number(def.params.summonCount) || 2);
      const dur = Number(def.params.durationSec) || 12;
      this.cooldowns.summon_demons = def.cooldownSec;

      const targetRoom = this.findNearestIntactDoorRoom(monster.x, monster.y, rooms);
      let spawned = 0;
      for (let i = 0; i < this._alliedDemons.length && spawned < count; i++) {
        const d = this._alliedDemons[i];
        if (d.active) continue;
        const offsetSign = spawned % 2 === 0 ? -1 : 1;
        d.active = true;
        d.x = monster.x + offsetSign * 24;
        d.y = monster.y + 10;
        d.hp = ALLIED_DEMON_MAX_HP;
        d.maxHp = ALLIED_DEMON_MAX_HP;
        d.dmg = Math.max(ALLIED_DEMON_DOOR_DMG, Math.round(monster.dmg * 0.7));
        d.atkCd = 0.2;
        d.remainingSec = dur;
        d.targetRoomId = targetRoom ? targetRoom.id : null;
        d.hitT = 0;
        callbacks.spawnParticles(d.x, d.y, '#ef4444', 8, 85);
        spawned++;
      }

      // If pool was already active from a prior cast, refresh oldest slots up to `count`
      for (let i = 0; i < this._alliedDemons.length && spawned < count; i++) {
        const d = this._alliedDemons[i];
        const offsetSign = spawned % 2 === 0 ? -1 : 1;
        d.active = true;
        d.x = monster.x + offsetSign * 24;
        d.y = monster.y + 10;
        d.hp = ALLIED_DEMON_MAX_HP;
        d.maxHp = ALLIED_DEMON_MAX_HP;
        d.dmg = Math.max(ALLIED_DEMON_DOOR_DMG, Math.round(monster.dmg * 0.7));
        d.atkCd = 0.2;
        d.remainingSec = dur;
        d.targetRoomId = targetRoom ? targetRoom.id : null;
        d.hitT = 0;
        spawned++;
      }

      callbacks.playSound('roar', 0.9);
      callbacks.addShake(6.5);
      callbacks.addShockwave(monster.x, monster.y, 110, '#ef4444');
      callbacks.spawnFloat(monster.x, monster.y - 38, 'SUMMONED 2 DEMONS (12s)!', '#f43f5e');
      callbacks.onEventFeed?.(`${monster.name} summoned 2 Allied Demons!`, 'danger');
      return { ok: true, skillId, cooldownSec: def.cooldownSec };
    }

    return { ok: false, reason: 'Unsupported active skill.' };
  }

  // ============================================================================
  // In-Match Level-Up 2-Card Draft (Levels 2, 4, 6, 8)
  // ============================================================================

  /**
   * Called whenever the Monster advances to a new 1-indexed match level (e.g., Lv 2, 3, ..., 8).
   * Triggers a 2-card draft at Levels 2 (Common), 4 (Rare), 6 (Rare w/ 2x Legendary chance), and 8 (Legendary).
   */
  onMonsterLevelUp(newMatchLevel: number): MonsterSkillDraftOffer | null {
    if (
      newMatchLevel !== 2 &&
      newMatchLevel !== 4 &&
      newMatchLevel !== 6 &&
      newMatchLevel !== 8
    ) {
      return null;
    }
    if (this.triggeredDraftLevels.has(newMatchLevel)) return null;
    this.triggeredDraftLevels.add(newMatchLevel);

    if (this.activeDraft !== null) {
      this.pendingDraftLevels.push(newMatchLevel);
      return this.activeDraft;
    }

    this.activeDraft = this.buildDraftOffer(newMatchLevel);
    return this.activeDraft;
  }

  /**
   * Computes tier upgrade probability for a given draft milestone level and current Menu Level rarity bonus.
   * Level 6 explicitly grants 2x the Level 4 Legendary upgrade probability.
   */
  getDraftUpgradeChance(level: 2 | 4 | 6 | 8): number {
    const bonus = this.rarityUpgradeBonusPct / 100;
    if (level === 2) {
      return Math.min(0.9, BASE_COMMON_TO_RARE_UPGRADE + bonus);
    }
    if (level === 4) {
      return Math.min(0.9, BASE_RARE_TO_LEGENDARY_UPGRADE + bonus * 0.5);
    }
    if (level === 6) {
      // Strictly 2x Legendary upgrade chance vs Level 4
      const lv4Chance = BASE_RARE_TO_LEGENDARY_UPGRADE + bonus * 0.5;
      return Math.min(0.95, lv4Chance * 2);
    }
    return 0;
  }

  private buildDraftOffer(level: 2 | 4 | 6 | 8): MonsterSkillDraftOffer | null {
    const baseTier: DraftableSkillTier =
      level === 2 ? 'common' : level === 8 ? 'legendary' : 'rare';
    const upgradeChance = this.getDraftUpgradeChance(level);

    const chosen: MonsterSkillId[] = [];
    for (let card = 0; card < 2; card++) {
      let desiredTier: DraftableSkillTier = baseTier;
      if (level === 2 && this.rng() < upgradeChance) {
        desiredTier = 'rare';
      } else if ((level === 4 || level === 6) && this.rng() < upgradeChance) {
        desiredTier = 'legendary';
      }

      const pick = this.pickRandomUnownedFromTierWithFallback(desiredTier, chosen);
      if (pick) {
        chosen.push(pick);
      }
    }

    if (chosen.length === 0) return null;

    return {
      triggerLevel: level,
      baseTier,
      options: chosen,
      requiresReplace: this.isSlotsFull(),
    };
  }

  private pickRandomUnownedFromTierWithFallback(
    preferredTier: DraftableSkillTier,
    exclude: readonly MonsterSkillId[],
  ): MonsterSkillId | null {
    const fallbackOrder: readonly DraftableSkillTier[] =
      preferredTier === 'legendary'
        ? ['legendary', 'rare', 'common']
        : preferredTier === 'rare'
          ? ['rare', 'legendary', 'common']
          : ['common', 'rare', 'legendary'];

    for (let ti = 0; ti < fallbackOrder.length; ti++) {
      const pool = getTierPool(fallbackOrder[ti]);
      const candidates: MonsterSkillId[] = [];
      for (let i = 0; i < pool.length; i++) {
        const sid = pool[i];
        if (!this.hasSkill(sid) && !exclude.includes(sid)) {
          candidates.push(sid);
        }
      }
      if (candidates.length > 0) {
        const idx = Math.floor(this.rng() * candidates.length);
        return candidates[Math.min(candidates.length - 1, idx)];
      }
    }
    return null;
  }

  /**
   * Accepts one of the offered draft cards. Enforces Menu-locked slot cap; when full,
   * caller must supply `replaceSkillId` (an existing slotted skill) or call `skipDraft()`.
   */
  selectDraftSkill(
    skillId: MonsterSkillId,
    monster: Monster | null,
    callbacks?: MonsterSkillEngineCallbacks,
    replaceSkillId?: MonsterSkillId,
  ): MonsterSkillActionResult {
    const offer = this.activeDraft;
    if (!offer) {
      return { ok: false, reason: 'No active skill draft.' };
    }
    if (!offer.options.includes(skillId)) {
      return { ok: false, reason: 'Selected skill is not in the current draft offer.' };
    }

    const equipRes = this.equipSlottedSkill(skillId, monster, callbacks, replaceSkillId);
    if (!equipRes.ok) {
      return equipRes;
    }

    this.advanceDraftQueue();
    return equipRes;
  }

  skipDraft(): MonsterSkillActionResult {
    if (!this.activeDraft) {
      return { ok: false, reason: 'No active skill draft.' };
    }
    this.advanceDraftQueue();
    return { ok: true };
  }

  private advanceDraftQueue(): void {
    this.activeDraft = null;
    while (this.pendingDraftLevels.length > 0 && this.activeDraft === null) {
      const nextLv = this.pendingDraftLevels.shift()!;
      this.activeDraft = this.buildDraftOffer(nextLv);
    }
  }

  // ============================================================================
  // Blood Crystal Actions: Instant Combat Heal & Direct Tier Buy
  // ============================================================================

  /**
   * Instant Combat Heal: Spend 1 Blood Crystal to heal 30% max HP (8s cooldown).
   */
  useBloodCrystalHeal(
    monster: Monster | null,
    callbacks: MonsterSkillEngineCallbacks,
  ): MonsterSkillActionResult {
    if (!monster || monster.hp <= 0) {
      return { ok: false, reason: 'Monster is not active.' };
    }
    if (this.bloodCrystalHealCd > 0) {
      return {
        ok: false,
        reason: `Combat Heal on cooldown (${Math.ceil(this.bloodCrystalHealCd)}s).`,
        cooldownSec: this.bloodCrystalHealCd,
      };
    }
    if (this.bloodCrystals < BLOOD_CRYSTAL_HEAL_COST) {
      return { ok: false, reason: 'Requires 1 Blood Crystal.' };
    }
    if (monster.hp >= monster.maxHp) {
      return { ok: false, reason: 'Already at full HP.' };
    }

    this.bloodCrystals -= BLOOD_CRYSTAL_HEAL_COST;
    this.bloodCrystalHealCd = BLOOD_CRYSTAL_HEAL_COOLDOWN_SEC;

    const targetHeal = Math.max(1, Math.round(monster.maxHp * BLOOD_CRYSTAL_HEAL_PCT));
    const beforeHp = monster.hp;
    monster.hp = Math.min(monster.maxHp, monster.hp + targetHeal);
    const actualHealed = Math.round(monster.hp - beforeHp);

    callbacks.playSound('cash', 0.9);
    callbacks.spawnParticles(monster.x, monster.y - 8, '#f43f5e', 12, 90);
    callbacks.spawnFloat(monster.x, monster.y - 36, `+${actualHealed} HP`, '#4ade80');
    return {
      ok: true,
      healedAmount: actualHealed,
      crystalCost: BLOOD_CRYSTAL_HEAL_COST,
      crystalsRemaining: this.bloodCrystals,
      cooldownSec: BLOOD_CRYSTAL_HEAL_COOLDOWN_SEC,
    };
  }

  /**
   * Direct Tier Buy: Spend 1 (Common), 2 (Rare), or 4 (Legendary) Blood Crystals
   * to directly unlock and equip an unowned skill, respecting the Menu-locked slot cap/replace rule.
   */
  buySkillWithBloodCrystals(
    skillId: MonsterSkillId,
    monster: Monster | null,
    callbacks?: MonsterSkillEngineCallbacks,
    replaceSkillId?: MonsterSkillId,
  ): MonsterSkillActionResult {
    const def: MonsterSkillDefinition | undefined = getMonsterSkillById(skillId);
    if (!def || def.tier === 'base' || def.crystalCost <= 0) {
      return { ok: false, reason: 'Skill cannot be purchased directly.' };
    }
    if (this.hasSkill(skillId)) {
      return { ok: false, reason: `${def.name} is already owned.` };
    }
    if (this.bloodCrystals < def.crystalCost) {
      return {
        ok: false,
        reason: `Requires ${def.crystalCost} Blood Crystal${def.crystalCost === 1 ? '' : 's'}.`,
        crystalCost: def.crystalCost,
        crystalsRemaining: this.bloodCrystals,
      };
    }

    // Validate slot cap BEFORE deducting crystals
    if (this.isSlotsFull()) {
      if (!replaceSkillId || !this.slottedSkills.includes(replaceSkillId)) {
        return {
          ok: false,
          reason: `All ${this.slotCap} skill slots are full. Choose an existing skill to replace.`,
          requiresReplace: true,
          crystalCost: def.crystalCost,
          crystalsRemaining: this.bloodCrystals,
        };
      }
    }

    const equipRes = this.equipSlottedSkill(skillId, monster, callbacks, replaceSkillId);
    if (!equipRes.ok) return equipRes;

    this.bloodCrystals -= def.crystalCost;

    // Refresh active draft requiresReplace flag in case buying filled the last slot
    if (this.activeDraft && !this.activeDraft.requiresReplace && this.isSlotsFull()) {
      this.activeDraft = {
        ...this.activeDraft,
        requiresReplace: true,
      };
    }

    return {
      ...equipRes,
      crystalCost: def.crystalCost,
      crystalsRemaining: this.bloodCrystals,
    };
  }

  private equipSlottedSkill(
    skillId: MonsterSkillId,
    monster: Monster | null,
    callbacks?: MonsterSkillEngineCallbacks,
    replaceSkillId?: MonsterSkillId,
  ): MonsterSkillActionResult {
    const def = getMonsterSkillById(skillId);
    if (!def || def.tier === 'base') {
      return { ok: false, reason: 'Invalid skill selection.' };
    }
    if (this.hasSkill(skillId)) {
      return { ok: false, reason: `${def.name} is already equipped.` };
    }

    let replaced: MonsterSkillId | undefined;
    if (this.isSlotsFull()) {
      if (!replaceSkillId) {
        return {
          ok: false,
          reason: `All ${this.slotCap} skill slots are full. Select a skill to replace or skip.`,
          requiresReplace: true,
        };
      }
      const idx = this.slottedSkills.indexOf(replaceSkillId);
      if (idx === -1) {
        return {
          ok: false,
          reason: 'Replacement target is not currently slotted.',
          requiresReplace: true,
        };
      }
      replaced = replaceSkillId;
      this.slottedSkills[idx] = skillId;
      if (replaceSkillId === 'thick_hide' && monster) {
        this.syncThickHideMaxHp(monster);
      }
    } else {
      this.slottedSkills.push(skillId);
    }

    if (skillId === 'thick_hide' && monster) {
      this.syncThickHideMaxHp(monster);
    }

    if (monster && callbacks) {
      callbacks.playSound('click', 0.9);
      callbacks.spawnParticles(monster.x, monster.y - 10, '#f43f5e', 10, 95);
      callbacks.spawnFloat(
        monster.x,
        monster.y - 40,
        replaced ? `SWAPPED: ${def.name.toUpperCase()}` : `SKILL: ${def.name.toUpperCase()}`,
        '#fb7185',
      );
      callbacks.onEventFeed?.(
        replaced
          ? `Monster replaced ${getMonsterSkillById(replaced)?.name ?? replaced} with ${def.name}!`
          : `Monster unlocked ${def.name}!`,
        'warn',
      );
    }

    return {
      ok: true,
      skillId,
      replacedSkillId: replaced,
    };
  }

  /**
   * Synchronizes `thick_hide` (+20% max HP) onto `monster.maxHp` cleanly on equip, replace, or level-up.
   */
  syncThickHideMaxHp(monster: Monster): void {
    const shouldHave = this.hasSkill('thick_hide');
    const mult = 1 + (Number(MONSTER_SKILLS.thick_hide.params.maxHpBonusPct) || 20) / 100;

    if (shouldHave && !this.thickHideApplied) {
      this.thickHideApplied = true;
      const oldMax = monster.maxHp;
      const newMax = Math.round(oldMax * mult);
      monster.maxHp = newMax;
      monster.hp = Math.min(newMax, monster.hp + (newMax - oldMax));
    } else if (!shouldHave && this.thickHideApplied) {
      this.thickHideApplied = false;
      const newMax = Math.max(1, Math.round(monster.maxHp / mult));
      monster.maxHp = newMax;
      monster.hp = Math.min(newMax, monster.hp);
    }
  }

  /**
   * Applies base HP from level-up while preserving `thick_hide` bonus without double-stacking.
   */
  applyMonsterLevelMaxHp(monster: Monster, baseLevelMaxHp: number): number {
    if (this.hasSkill('thick_hide')) {
      this.thickHideApplied = true;
      const scaled = Math.round(baseLevelMaxHp * this.getMaxHpMultiplier());
      monster.maxHp = scaled;
      return scaled;
    }
    this.thickHideApplied = false;
    monster.maxHp = baseLevelMaxHp;
    return baseLevelMaxHp;
  }

  // ============================================================================
  // Per-Frame Update (Zero Allocations) & Allied Demon Helpers
  // ============================================================================

  update(
    dt: number,
    monster: Monster | null,
    rooms: readonly Room[],
    callbacks: MonsterSkillEngineCallbacks,
  ): void {
    // Tick skill cooldowns in-place (zero allocations)
    if (this.cooldowns.shadow_dash > 0) this.cooldowns.shadow_dash = Math.max(0, this.cooldowns.shadow_dash - dt);
    if (this.cooldowns.blood_frenzy > 0) this.cooldowns.blood_frenzy = Math.max(0, this.cooldowns.blood_frenzy - dt);
    if (this.cooldowns.king_of_night > 0) this.cooldowns.king_of_night = Math.max(0, this.cooldowns.king_of_night - dt);
    if (this.cooldowns.hellfire_emp > 0) this.cooldowns.hellfire_emp = Math.max(0, this.cooldowns.hellfire_emp - dt);
    if (this.cooldowns.summon_demons > 0) this.cooldowns.summon_demons = Math.max(0, this.cooldowns.summon_demons - dt);

    if (this.bloodCrystalHealCd > 0) {
      this.bloodCrystalHealCd = Math.max(0, this.bloodCrystalHealCd - dt);
    }

    if (this.shadowDashTimer > 0) {
      this.shadowDashTimer = Math.max(0, this.shadowDashTimer - dt);
    }
    if (this.bloodFrenzyTimer > 0) {
      this.bloodFrenzyTimer = Math.max(0, this.bloodFrenzyTimer - dt);
    }
    if (this.mapBlackoutTimer > 0) {
      this.mapBlackoutTimer = Math.max(0, this.mapBlackoutTimer - dt);
      if (monster && monster.hp > 0 && this.mapBlackoutTimer > 0) {
        monster.blackoutT = Math.max(monster.blackoutT, this.mapBlackoutTimer);
      }
    }

    // Update summoned allied demons (12s duration, move to nearest door & assault it)
    for (let i = 0; i < this._alliedDemons.length; i++) {
      const d = this._alliedDemons[i];
      if (!d.active) continue;

      d.remainingSec -= dt;
      if (d.hitT > 0) d.hitT = Math.max(0, d.hitT - dt);
      if (d.atkCd > 0) d.atkCd = Math.max(0, d.atkCd - dt);

      if (d.remainingSec <= 0 || d.hp <= 0) {
        d.active = false;
        d.targetRoomId = null;
        callbacks.spawnParticles(d.x, d.y, '#ef4444', 7, 75);
        continue;
      }

      let targetRoom: Room | null =
        d.targetRoomId !== null ? rooms[d.targetRoomId] ?? null : null;
      if (!targetRoom || targetRoom.doorBroken) {
        targetRoom = this.findNearestIntactDoorRoom(d.x, d.y, rooms);
        d.targetRoomId = targetRoom ? targetRoom.id : null;
      }
      if (!targetRoom) continue;

      const tx = targetRoom.door.outX;
      const ty = targetRoom.door.outY;
      const dx = tx - d.x;
      const dy = ty - d.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 14) {
        const step = Math.min(dist, d.speed * dt);
        callbacks.moveActorWithCollision(d, (dx / dist) * step, (dy / dist) * step);
      }

      const doorDx = Math.max(0, Math.abs(d.x - targetRoom.door.x) - 20);
      const doorDy = Math.max(0, Math.abs(d.y - targetRoom.door.y) - 40);
      const doorBoxDist = Math.hypot(doorDx, doorDy);
      if (doorBoxDist <= d.radius + 45 && d.atkCd <= 0) {
        d.atkCd = ALLIED_DEMON_ATK_CD;
        callbacks.onDoorDamaged(targetRoom, d.dmg, 'SUMMONED DEMON');
      }
    }
  }

  getActiveAlliedDemonCount(): number {
    let count = 0;
    for (let i = 0; i < this._alliedDemons.length; i++) {
      if (this._alliedDemons[i].active) count++;
    }
    return count;
  }

  /**
   * Finds the nearest active summoned demon within turret range so allied demons tank turret fire.
   */
  findNearestAlliedDemon(x: number, y: number, maxRange: number): SummonedAlliedDemon | null {
    let best: SummonedAlliedDemon | null = null;
    let bestDistSq = maxRange * maxRange;
    for (let i = 0; i < this._alliedDemons.length; i++) {
      const d = this._alliedDemons[i];
      if (!d.active || d.hp <= 0) continue;
      const dx = d.x - x;
      const dy = d.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = d;
      }
    }
    return best;
  }

  damageAlliedDemon(
    demonId: number,
    dmg: number,
    callbacks: MonsterSkillEngineCallbacks,
  ): boolean {
    for (let i = 0; i < this._alliedDemons.length; i++) {
      const d = this._alliedDemons[i];
      if (!d.active || d.id !== demonId) continue;
      d.hp = Math.max(0, d.hp - dmg);
      d.hitT = 0.16;
      callbacks.spawnParticles(d.x, d.y - 6, '#f97316', 3, 60);
      if (d.hp <= 0) {
        d.active = false;
        d.targetRoomId = null;
        callbacks.spawnParticles(d.x, d.y, '#ef4444', 9, 88);
      }
      return true;
    }
    return false;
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
  // Post-Match Nightmare XP Award
  // ============================================================================

  /**
   * Persists Nightmare XP earned at match end via `monsterProgressionService`.
   * High award on Victory; smaller award on Defeat based on kills & doors broken.
   */
  awardMatchEndNightmareXp(input: MonsterMatchXpInput): MonsterMatchNightmareXpAward | null {
    if (this.matchXpAwarded) return this.lastMatchXpAward;
    this.matchXpAwarded = true;
    const award = monsterProgressionService.recordMonsterMatchResult(input);
    this.lastMatchXpAward = award;
    return award;
  }
}
