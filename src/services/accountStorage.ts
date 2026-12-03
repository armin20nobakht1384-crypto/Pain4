import { getContractById } from '../game/cursedContracts';
import type { MatchEndResult, Role } from '../game/types';
import {
  BLOOD_OFFERINGS,
  GACHA_CRATES,
  MENU_BLACK_MARKET_CONVERSIONS,
  ROOM_UPGRADE_MAX_LEVEL,
  SOUL_SHARD_VALUES,
  calculateBloodKeysReward,
  calculateNightmareXpReward,
  calculateSoulShardsReward,
  extractMatchRiskStats,
  getBlackMarketGearById,
  getDirectCardBloodKeyPrice,
  getLoadoutItemById,
  getNextRoomUpgradeInfo,
  getNightmareCosmeticById,
  getNightmareProgress,
  getRoomUpgradeItemById,
  getRoomUpgradeMaxAllowedLevel,
  getSoulShardIapPackById,
  getSoulShardSkinById,
  getUnlockedCosmeticsForLevel,
  getUtcDateKey,
  getVictoryVaultItemById,
  getWinStreakBounty,
  requestRewardedAd,
  resolveMatchExtraction,
  rollGachaCrate,
  type BlackMarketGearId,
  type BlackMarketGearSlot,
  type BloodOfferingId,
  type CosmeticCategory,
  type EmeraldConversionId,
  type EquippedBlackMarketGear,
  type GachaCrateId,
  type GachaRollResult,
  type MatchExtractionInput,
  type MatchExtractionResult,
  type MatchRiskStats,
  type NightmareLevelProgress,
  type RoomUpgradeItemId,
  type RoomUpgradeLevels,
  type SoulShardIapPackDef,
  type SoulShardsBreakdownItem,
  type WinStreakBounty,
} from '../game/metaProgression';

export type AvatarId =
  | 'plague-mask'
  | 'lantern-scout'
  | 'cursed-skull'
  | 'night-stalker'
  | 'iron-warden'
  | 'blood-hood';

export const VALID_AVATAR_IDS: readonly AvatarId[] = [
  'plague-mask',
  'lantern-scout',
  'cursed-skull',
  'night-stalker',
  'iron-warden',
  'blood-hood',
] as const;

export interface LifetimeStats {
  matchesPlayed: number;
  wins: number;
  nightsSurvived: number;
  zombiesKilled: number;
  totalDamageDealt: number;
  bestSurvivalTime: number;
}

export interface EquippedCosmetics {
  doorSkin: string | null;
  bloodBaitTrail: string | null;
  monsterAura: string | null;
  prestigeTag: string | null;
}

export interface DailyAdShardsState {
  dateKey: string;
  count: number;
}

export interface WatchAdShardsStatus {
  dateKey: string;
  used: number;
  remaining: number;
  limit: number;
  reward: number;
}

export interface LastMatchRewardSnapshot {
  soulShards: number;
  bloodKeys: number;
  nightmareXp: number;
  xp: number;
  emeraldsBanked?: number;
  emeraldsLost?: number;
  lootedSoulShardsPersisted?: number;
  doubled: boolean;
  won: boolean;
}

export interface PlayerProfile {
  version: 1;
  callsign: string;
  avatarId: AvatarId;
  xp: number;
  level: number;
  stats: LifetimeStats;
  updatedAt: number;
  soulShards: number;
  bloodKeys: number;
  emeralds: number;
  nightmareXp: number;
  winStreak: number;
  restorableWinStreak: number;
  roomUpgrades: RoomUpgradeLevels;
  unlockedGearIds: BlackMarketGearId[];
  equippedGear: EquippedBlackMarketGear;
  dailyAdShards: DailyAdShardsState;
  unlockedContractIds: string[];
  unlockedLoadoutIds: string[];
  equippedSurvivorPerk: string | null;
  equippedMonsterRelic: string | null;
  unlockedCosmeticIds: string[];
  equippedCosmetics: EquippedCosmetics;
  pendingBloodOffering: BloodOfferingId | null;
  lastMatchRewards: LastMatchRewardSnapshot | null;
}

export interface PostMatchMetaSummary {
  soulShardsEarned: number;
  shardBreakdown: SoulShardsBreakdownItem[];
  bloodKeysEarned: number;
  emeraldsBanked: number;
  emeraldsLost: number;
  lootedSoulShardsPersisted: number;
  nightmareXpEarned: number;
  beforeNightmare: NightmareLevelProgress;
  afterNightmare: NightmareLevelProgress;
  newlyUnlockedCosmeticIds: string[];
  winStreakBefore: number;
  winStreakAfter: number;
  bounty: WinStreakBounty;
  canKeepStreak: boolean;
  canDoubleRewards: boolean;
}

export interface XpBreakdownItem {
  id: 'nights' | 'damage' | 'zombies' | 'victory';
  label: string;
  detail: string;
  xp: number;
  accent?: 'crimson' | 'gold' | 'bone';
}

export interface MatchXpSummary {
  items: XpBreakdownItem[];
  totalXp: number;
  beforeLevel: number;
  beforeXp: number;
  beforeXpRequired: number;
  beforeRankTitle: string;
  afterLevel: number;
  afterXp: number;
  afterXpRequired: number;
  afterRankTitle: string;
  leveledUp: boolean;
  levelsGained: number;
  rankUnlocked: boolean;
}

export interface IAccountStorageAdapter {
  load(): string | null;
  save(serialized: string): void;
  clear(): void;
}

export const ACCOUNT_STORAGE_KEY = 'yna_survivor_account_v1';
export const SAVE_CODE_PREFIX = 'YNA1:';

export class LocalStorageAccountAdapter implements IAccountStorageAdapter {
  private readonly storageKey: string;

  constructor(storageKey: string = ACCOUNT_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  load(): string | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      return window.localStorage.getItem(this.storageKey);
    } catch {
      return null;
    }
  }

  save(serialized: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(this.storageKey, serialized);
    } catch {
      // Ignore quota / private mode failures without disrupting gameplay
    }
  }

  clear(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage failures
    }
  }
}

export class MemoryAccountAdapter implements IAccountStorageAdapter {
  private value: string | null = null;

  load(): string | null {
    return this.value;
  }

  save(serialized: string): void {
    this.value = serialized;
  }

  clear(): void {
    this.value = null;
  }
}

export interface RankTier {
  minLevel: number;
  title: string;
}

export const RANK_TIERS: readonly RankTier[] = [
  { minLevel: 15, title: 'APEX SURVIVOR' },
  { minLevel: 10, title: 'CURSE BREAKER' },
  { minLevel: 6, title: 'GRAVE KEEPER' },
  { minLevel: 3, title: 'NIGHT WATCH' },
  { minLevel: 1, title: 'FRESH MEAT' },
] as const;

/**
 * Smooth exponential progression curve: round(100 * level^1.35) XP per level.
 */
export function getXpForNextLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  return Math.round(100 * Math.pow(safeLv, 1.35));
}

export function getRankTitle(level: number): string {
  const safeLv = Math.max(1, Math.floor(level));
  for (const tier of RANK_TIERS) {
    if (safeLv >= tier.minLevel) return tier.title;
  }
  return 'FRESH MEAT';
}

export function formatRankLabel(level: number): string {
  return `LV.${Math.max(1, Math.floor(level))} ${getRankTitle(level)}`;
}

export function sanitizeCallsign(raw: string, fallback?: string): string {
  const cleaned = raw
    .replace(/[^\w\s\-'.]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  if (cleaned.length >= 2) return cleaned;
  return fallback ?? generateDefaultCallsign();
}

export function generateDefaultCallsign(): string {
  const digits = Math.floor(100 + Math.random() * 900);
  return `Prey_${digits}`;
}

export function createDefaultProfile(now: number = Date.now()): PlayerProfile {
  return {
    version: 1,
    callsign: generateDefaultCallsign(),
    avatarId: 'plague-mask',
    xp: 0,
    level: 1,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      nightsSurvived: 0,
      zombiesKilled: 0,
      totalDamageDealt: 0,
      bestSurvivalTime: 0,
    },
    updatedAt: now,
    soulShards: 0,
    bloodKeys: 0,
    emeralds: 0,
    nightmareXp: 0,
    winStreak: 0,
    restorableWinStreak: 0,
    roomUpgrades: {
      bed: 1,
      door: 1,
    },
    unlockedGearIds: [],
    equippedGear: {
      weapon: null,
      wearable: null,
    },
    dailyAdShards: {
      dateKey: getUtcDateKey(now),
      count: 0,
    },
    unlockedContractIds: [],
    unlockedLoadoutIds: [],
    equippedSurvivorPerk: null,
    equippedMonsterRelic: null,
    unlockedCosmeticIds: [],
    equippedCosmetics: {
      doorSkin: null,
      bloodBaitTrail: null,
      monsterAura: null,
      prestigeTag: null,
    },
    pendingBloodOffering: null,
    lastMatchRewards: null,
  };
}

function clampNonNegInt(value: unknown, max = 1_000_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function sanitizeStringArray(value: unknown, maxItems = 200): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= maxItems) break;
  }
  return result;
}

function sanitizeNullableId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeLevelAndXp(levelInput: number, xpInput: number): { level: number; xp: number } {
  let level = Math.max(1, Math.min(999, Math.floor(levelInput)));
  let xp = Math.max(0, Math.floor(xpInput));
  let guard = 0;
  while (xp >= getXpForNextLevel(level) && level < 999 && guard < 1000) {
    xp -= getXpForNextLevel(level);
    level += 1;
    guard += 1;
  }
  return { level, xp };
}

export function validateAndNormalizeProfile(raw: unknown): PlayerProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (obj.version !== undefined && obj.version !== 1) return null;

  const avatarId: AvatarId =
    typeof obj.avatarId === 'string' &&
    (VALID_AVATAR_IDS as readonly string[]).includes(obj.avatarId)
      ? (obj.avatarId as AvatarId)
      : 'plague-mask';

  const rawCallsign = typeof obj.callsign === 'string' ? obj.callsign : '';
  const callsign = sanitizeCallsign(rawCallsign);

  const rawLevel =
    typeof obj.level === 'number' && Number.isFinite(obj.level) ? obj.level : 1;
  const rawXp = typeof obj.xp === 'number' && Number.isFinite(obj.xp) ? obj.xp : 0;
  const { level, xp } = normalizeLevelAndXp(rawLevel, rawXp);

  const s = (obj.stats && typeof obj.stats === 'object'
    ? obj.stats
    : {}) as Record<string, unknown>;

  const stats: LifetimeStats = {
    matchesPlayed: clampNonNegInt(s.matchesPlayed),
    wins: clampNonNegInt(s.wins),
    nightsSurvived: clampNonNegInt(s.nightsSurvived),
    zombiesKilled: clampNonNegInt(s.zombiesKilled),
    totalDamageDealt: clampNonNegInt(s.totalDamageDealt),
    bestSurvivalTime: clampNonNegInt(s.bestSurvivalTime),
  };

  if (stats.wins > stats.matchesPlayed) {
    stats.matchesPlayed = stats.wins;
  }

  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0
      ? Math.floor(obj.updatedAt)
      : Date.now();

  const soulShards = clampNonNegInt(obj.soulShards);
  const bloodKeys = clampNonNegInt(obj.bloodKeys);
  const emeralds = clampNonNegInt(obj.emeralds);
  const nightmareXp = clampNonNegInt(obj.nightmareXp);
  const winStreak = clampNonNegInt(obj.winStreak, 9999);
  const restorableWinStreak =
    winStreak === 0 ? clampNonNegInt(obj.restorableWinStreak, 9999) : 0;

  const maxRoomUpgradeForAccount = getRoomUpgradeMaxAllowedLevel(level);
  const rawRoomUpgrades = (obj.roomUpgrades && typeof obj.roomUpgrades === 'object'
    ? obj.roomUpgrades
    : {}) as Record<string, unknown>;
  const clampRoomLv = (val: unknown): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
    return Math.max(1, Math.min(ROOM_UPGRADE_MAX_LEVEL, maxRoomUpgradeForAccount, Math.floor(val)));
  };
  const roomUpgrades: RoomUpgradeLevels = {
    bed: clampRoomLv(rawRoomUpgrades.bed),
    door: clampRoomLv(rawRoomUpgrades.door),
  };

  const unlockedGearIds = sanitizeStringArray(obj.unlockedGearIds).filter(
    (id): id is BlackMarketGearId => getBlackMarketGearById(id) !== null,
  );
  const rawEquippedGear = (obj.equippedGear && typeof obj.equippedGear === 'object'
    ? obj.equippedGear
    : {}) as Record<string, unknown>;
  const validateGearSlot = (
    val: unknown,
    slot: BlackMarketGearSlot,
  ): BlackMarketGearId | null => {
    const id = sanitizeNullableId(val);
    if (!id || !unlockedGearIds.includes(id as BlackMarketGearId)) return null;
    const def = getBlackMarketGearById(id);
    return def && def.slot === slot ? def.id : null;
  };
  const equippedGear: EquippedBlackMarketGear = {
    weapon: validateGearSlot(rawEquippedGear.weapon, 'weapon'),
    wearable: validateGearSlot(rawEquippedGear.wearable, 'wearable'),
  };

  const rawDailyAd = (obj.dailyAdShards && typeof obj.dailyAdShards === 'object'
    ? obj.dailyAdShards
    : {}) as Record<string, unknown>;
  const dailyAdDateKey =
    typeof rawDailyAd.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDailyAd.dateKey)
      ? rawDailyAd.dateKey
      : getUtcDateKey(updatedAt);
  const dailyAdShards: DailyAdShardsState = {
    dateKey: dailyAdDateKey,
    count: clampNonNegInt(rawDailyAd.count, SOUL_SHARD_VALUES.WATCH_AD_DAILY_LIMIT),
  };

  const unlockedContractIds = sanitizeStringArray(obj.unlockedContractIds);
  const unlockedLoadoutIds = sanitizeStringArray(obj.unlockedLoadoutIds).filter(
    (id) => getLoadoutItemById(id) !== null,
  );

  const rawSurvivorPerk = sanitizeNullableId(obj.equippedSurvivorPerk);
  const survivorPerkDef = rawSurvivorPerk ? getLoadoutItemById(rawSurvivorPerk) : null;
  const equippedSurvivorPerk =
    survivorPerkDef &&
    survivorPerkDef.slot === 'survivorPerk' &&
    unlockedLoadoutIds.includes(survivorPerkDef.id)
      ? survivorPerkDef.id
      : null;

  const rawMonsterRelic = sanitizeNullableId(obj.equippedMonsterRelic);
  const monsterRelicDef = rawMonsterRelic ? getLoadoutItemById(rawMonsterRelic) : null;
  const equippedMonsterRelic =
    monsterRelicDef &&
    monsterRelicDef.slot === 'monsterRelic' &&
    unlockedLoadoutIds.includes(monsterRelicDef.id)
      ? monsterRelicDef.id
      : null;

  const nightmareProgress = getNightmareProgress(nightmareXp);
  const milestoneCosmetics = getUnlockedCosmeticsForLevel(nightmareProgress.level).map(
    (c) => c.id,
  );
  const unlockedCosmeticIds = Array.from(
    new Set([...sanitizeStringArray(obj.unlockedCosmeticIds), ...milestoneCosmetics]),
  );

  const rawEq = (obj.equippedCosmetics && typeof obj.equippedCosmetics === 'object'
    ? obj.equippedCosmetics
    : {}) as Record<string, unknown>;

  const validateCosmeticSlot = (
    idVal: unknown,
    category: CosmeticCategory,
  ): string | null => {
    const id = sanitizeNullableId(idVal);
    if (!id || !unlockedCosmeticIds.includes(id)) return null;
    if (category === 'prestigeTag') {
      const vaultItem = getVictoryVaultItemById(id);
      return vaultItem && vaultItem.kind === 'prestige_tag' ? id : null;
    }
    const def = getNightmareCosmeticById(id) ?? getSoulShardSkinById(id);
    return def && def.category === category ? id : null;
  };

  const equippedCosmetics: EquippedCosmetics = {
    doorSkin: validateCosmeticSlot(rawEq.doorSkin, 'doorSkin'),
    bloodBaitTrail: validateCosmeticSlot(rawEq.bloodBaitTrail, 'bloodBaitTrail'),
    monsterAura: validateCosmeticSlot(rawEq.monsterAura, 'monsterAura'),
    prestigeTag: validateCosmeticSlot(rawEq.prestigeTag, 'prestigeTag'),
  };

  const pendingBloodOffering: BloodOfferingId | null =
    obj.pendingBloodOffering === 'cursed_reroll_plus' ? 'cursed_reroll_plus' : null;

  let lastMatchRewards: LastMatchRewardSnapshot | null = null;
  if (obj.lastMatchRewards && typeof obj.lastMatchRewards === 'object') {
    const lmr = obj.lastMatchRewards as Record<string, unknown>;
    lastMatchRewards = {
      soulShards: clampNonNegInt(lmr.soulShards),
      bloodKeys: clampNonNegInt(lmr.bloodKeys),
      nightmareXp: clampNonNegInt(lmr.nightmareXp),
      xp: clampNonNegInt(lmr.xp),
      emeraldsBanked: clampNonNegInt(lmr.emeraldsBanked),
      emeraldsLost: clampNonNegInt(lmr.emeraldsLost),
      lootedSoulShardsPersisted: clampNonNegInt(lmr.lootedSoulShardsPersisted),
      doubled: Boolean(lmr.doubled),
      won: Boolean(lmr.won),
    };
  }

  return {
    version: 1,
    callsign,
    avatarId,
    xp,
    level,
    stats,
    updatedAt,
    soulShards,
    bloodKeys,
    emeralds,
    nightmareXp,
    winStreak,
    restorableWinStreak,
    roomUpgrades,
    unlockedGearIds,
    equippedGear,
    dailyAdShards,
    unlockedContractIds,
    unlockedLoadoutIds,
    equippedSurvivorPerk,
    equippedMonsterRelic,
    unlockedCosmeticIds,
    equippedCosmetics,
    pendingBloodOffering,
    lastMatchRewards,
  };
}

function toBase64Utf8(text: string): string {
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  return Buffer.from(text, 'utf-8').toString('base64');
}

function fromBase64Utf8(encoded: string): string {
  if (typeof atob === 'function') {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(encoded, 'base64').toString('utf-8');
}

export function calculateMatchXp(result: MatchEndResult): {
  items: XpBreakdownItem[];
  totalXp: number;
} {
  const nights = Math.max(0, Math.floor(result.stats.nightsSurvived ?? 0));
  const dmg = Math.max(0, Math.round(result.stats.dmg ?? 0));
  const zombies = Math.max(0, Math.floor(result.stats.zombiesKilled ?? 0));
  const eliminations = Math.max(0, Math.floor(result.stats.kills ?? 0));
  const role: Role = result.role;

  const nightsXp = nights * 50;
  const dmgXp = dmg > 0 ? Math.max(5, Math.min(300, Math.round(dmg * 0.18))) : 0;
  const slayCount = role === 'monster' ? eliminations : zombies;
  const slayXp = role === 'monster' ? eliminations * 40 : zombies * 25;
  const victoryXp = result.won ? 125 : 0;

  const items: XpBreakdownItem[] = [
    {
      id: 'nights',
      label: 'Nights Survived',
      detail: nights === 1 ? '1 night' : `${nights} nights`,
      xp: nightsXp,
      accent: 'bone',
    },
    {
      id: 'damage',
      label: 'Damage Dealt',
      detail: `${dmg.toLocaleString()} dmg`,
      xp: dmgXp,
      accent: 'bone',
    },
    {
      id: 'zombies',
      label: role === 'monster' ? 'Prey Eliminated' : 'Zombies Slain',
      detail: `${slayCount} slain`,
      xp: slayXp,
      accent: 'crimson',
    },
    {
      id: 'victory',
      label: 'Victory Bonus',
      detail: result.won ? 'Survived' : 'Defeated',
      xp: victoryXp,
      accent: 'gold',
    },
  ];

  const totalXp = nightsXp + dmgXp + slayXp + victoryXp;
  return { items, totalXp };
}

export class AccountStorageService {
  private adapter: IAccountStorageAdapter;
  private cached: PlayerProfile | null = null;

  constructor(adapter: IAccountStorageAdapter = new LocalStorageAccountAdapter()) {
    this.adapter = adapter;
  }

  /**
   * Swap storage backend cleanly (e.g. LocalStorage -> Firebase/Supabase) without touching GameEngine or UI.
   */
  setAdapter(adapter: IAccountStorageAdapter): void {
    this.adapter = adapter;
    this.cached = null;
  }

  ensureGuestProfile(): PlayerProfile {
    return this.getProfile();
  }

  getProfile(): PlayerProfile {
    if (this.cached) return this.cached;
    const raw = this.adapter.load();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const valid = validateAndNormalizeProfile(parsed);
        if (valid) {
          this.cached = valid;
          return valid;
        }
      } catch {
        // Corrupted payload falls through to a fresh silent guest profile
      }
    }
    const created = createDefaultProfile();
    this.saveProfile(created);
    return created;
  }

  saveProfile(profile: PlayerProfile): PlayerProfile {
    const normalized = validateAndNormalizeProfile(profile) ?? createDefaultProfile();
    const stamped: PlayerProfile = {
      ...normalized,
      updatedAt: Date.now(),
    };
    this.cached = stamped;
    this.adapter.save(JSON.stringify(stamped));
    return stamped;
  }

  updateIdentity(patch: { callsign?: string; avatarId?: AvatarId }): PlayerProfile {
    const current = this.getProfile();
    const nextCallsign =
      patch.callsign !== undefined
        ? sanitizeCallsign(patch.callsign, current.callsign)
        : current.callsign;
    const nextAvatar =
      patch.avatarId && (VALID_AVATAR_IDS as readonly string[]).includes(patch.avatarId)
        ? patch.avatarId
        : current.avatarId;

    return this.saveProfile({
      ...current,
      callsign: nextCallsign,
      avatarId: nextAvatar,
    });
  }

  /**
   * Character gear & weapons are strictly removed from Soul Shard purchases.
   * Retained for interface compatibility; always rejects Soul Shard gear purchases.
   */
  unlockLoadoutItem(
    _itemId: string,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    return {
      ok: false,
      error: 'Character gear and weapons cannot be purchased with Soul Shards. Use Emeralds in the Black Market.',
    };
  }

  // ============================================================================
  // Blood Keys: Direct Card Buy & 3 Gacha Crates (with Duplicate Shard Conversion)
  // ============================================================================

  buyCardWithBloodKeys(
    cardId: string,
  ): { ok: true; profile: PlayerProfile; price: number } | { ok: false; error: string } {
    const card = getContractById(cardId);
    if (!card) {
      return { ok: false, error: 'Unknown card.' };
    }
    const current = this.getProfile();
    if (card.unlockedByDefault || current.unlockedContractIds.includes(card.id)) {
      return { ok: false, error: 'Card already unlocked.' };
    }
    const price = getDirectCardBloodKeyPrice(card.rarity);
    if (price === null) {
      return { ok: false, error: 'Common cards are not sold directly for Blood Keys.' };
    }
    if (current.bloodKeys < price) {
      return { ok: false, error: 'Not enough Blood Keys.' };
    }

    const updated = this.saveProfile({
      ...current,
      bloodKeys: current.bloodKeys - price,
      unlockedContractIds: [...current.unlockedContractIds, card.id],
    });
    return { ok: true, profile: updated, price };
  }

  openGachaCrate(
    crateId: GachaCrateId,
    rng: () => number = Math.random,
  ): { ok: true; profile: PlayerProfile; result: GachaRollResult } | { ok: false; error: string } {
    const crate = GACHA_CRATES[crateId];
    if (!crate) {
      return { ok: false, error: 'Unknown Gacha Crate.' };
    }
    const current = this.getProfile();
    if (current.bloodKeys < crate.bloodKeyCost) {
      return { ok: false, error: 'Not enough Blood Keys.' };
    }

    const result = rollGachaCrate(crateId, current.unlockedContractIds, rng);
    const updated = this.saveProfile({
      ...current,
      bloodKeys: current.bloodKeys - crate.bloodKeyCost,
      soulShards: current.soulShards + result.duplicateSoulShards,
      unlockedContractIds: result.isDuplicate
        ? current.unlockedContractIds
        : [...current.unlockedContractIds, result.card.id],
    });
    return { ok: true, profile: updated, result };
  }

  // ============================================================================
  // Soul Shards: Watch Ad (+40, max 5/day), IAP Placeholder, Room Upgrades & Skins
  // ============================================================================

  getWatchAdShardsStatus(now: number = Date.now()): WatchAdShardsStatus {
    const current = this.getProfile();
    const dateKey = getUtcDateKey(now);
    const used = current.dailyAdShards.dateKey === dateKey ? current.dailyAdShards.count : 0;
    const limit = SOUL_SHARD_VALUES.WATCH_AD_DAILY_LIMIT;
    return {
      dateKey,
      used,
      remaining: Math.max(0, limit - used),
      limit,
      reward: SOUL_SHARD_VALUES.WATCH_AD_REWARD,
    };
  }

  claimWatchAdSoulShards(
    now: number = Date.now(),
  ):
    | { ok: true; profile: PlayerProfile; shardsAwarded: number; status: WatchAdShardsStatus }
    | { ok: false; error: string; status: WatchAdShardsStatus } {
    const status = this.getWatchAdShardsStatus(now);
    if (status.remaining <= 0) {
      return {
        ok: false,
        error: `Daily Watch Ad limit reached (${status.limit}/${status.limit}).`,
        status,
      };
    }

    const current = this.getProfile();
    const nextCount = status.used + 1;
    const reward = SOUL_SHARD_VALUES.WATCH_AD_REWARD;
    const updated = this.saveProfile({
      ...current,
      soulShards: current.soulShards + reward,
      dailyAdShards: {
        dateKey: status.dateKey,
        count: nextCount,
      },
    });
    return {
      ok: true,
      profile: updated,
      shardsAwarded: reward,
      status: {
        ...status,
        used: nextCount,
        remaining: Math.max(0, status.limit - nextCount),
      },
    };
  }

  async watchAdForSoulShards(
    now: number = Date.now(),
  ): Promise<
    | { ok: true; profile: PlayerProfile; shardsAwarded: number; status: WatchAdShardsStatus }
    | { ok: false; error: string; status: WatchAdShardsStatus }
  > {
    const status = this.getWatchAdShardsStatus(now);
    if (status.remaining <= 0) {
      return {
        ok: false,
        error: `Daily Watch Ad limit reached (${status.limit}/${status.limit}).`,
        status,
      };
    }
    const completed = await requestRewardedAd('soul_shards_ad');
    if (!completed) {
      return { ok: false, error: 'Rewarded ad was not completed.', status };
    }
    return this.claimWatchAdSoulShards(now);
  }

  purchaseSoulShardIapPlaceholder(
    packId: string,
    opts?: { simulateGrant?: boolean },
  ):
    | { ok: true; profile: PlayerProfile; pack: SoulShardIapPackDef; simulated: true }
    | { ok: false; error: string; status: 'placeholder' | 'invalid'; pack: SoulShardIapPackDef | null } {
    const pack = getSoulShardIapPackById(packId);
    if (!pack) {
      return { ok: false, error: 'Unknown Soul Shard IAP pack.', status: 'invalid', pack: null };
    }
    if (!opts?.simulateGrant) {
      return {
        ok: false,
        error: `Store IAP placeholder (${pack.name} · ${pack.priceUsd}) is not yet connected.`,
        status: 'placeholder',
        pack,
      };
    }
    const current = this.getProfile();
    const updated = this.saveProfile({
      ...current,
      soulShards: current.soulShards + pack.shards,
    });
    return { ok: true, profile: updated, pack, simulated: true };
  }

  upgradeRoomItem(
    itemId: RoomUpgradeItemId,
  ):
    | { ok: true; profile: PlayerProfile; itemId: RoomUpgradeItemId; newLevel: number; shardCost: number }
    | { ok: false; error: string } {
    const def = getRoomUpgradeItemById(itemId);
    if (!def) {
      return { ok: false, error: 'Unknown room item.' };
    }
    const current = this.getProfile();
    const currentLv = current.roomUpgrades[itemId] ?? 1;
    const info = getNextRoomUpgradeInfo(currentLv, current.level, current.soulShards);

    if (info.cappedByMaxLevel || info.nextLevel === null || info.shardCost === null) {
      return { ok: false, error: `${def.name} is already at max Level ${ROOM_UPGRADE_MAX_LEVEL}.` };
    }
    if (info.cappedByAccountLevel) {
      return {
        ok: false,
        error: `Requires Account Level ${info.requiredAccountLevel} to upgrade ${def.name} to Lv.${info.nextLevel}.`,
      };
    }
    if (current.soulShards < info.shardCost) {
      return { ok: false, error: 'Not enough Soul Shards.' };
    }

    const updated = this.saveProfile({
      ...current,
      soulShards: current.soulShards - info.shardCost,
      roomUpgrades: {
        ...current.roomUpgrades,
        [itemId]: info.nextLevel,
      },
    });
    return {
      ok: true,
      profile: updated,
      itemId,
      newLevel: info.nextLevel,
      shardCost: info.shardCost,
    };
  }

  buySkinWithSoulShards(
    skinId: string,
  ): { ok: true; profile: PlayerProfile; shardCost: number } | { ok: false; error: string } {
    const skin = getSoulShardSkinById(skinId);
    if (!skin) {
      return { ok: false, error: 'Unknown skin.' };
    }
    const current = this.getProfile();
    if (current.unlockedCosmeticIds.includes(skin.id)) {
      return { ok: false, error: 'Skin already unlocked.' };
    }
    if (current.soulShards < skin.shardCost) {
      return { ok: false, error: 'Not enough Soul Shards.' };
    }

    const updated = this.saveProfile({
      ...current,
      soulShards: current.soulShards - skin.shardCost,
      unlockedCosmeticIds: [...current.unlockedCosmeticIds, skin.id],
    });
    return { ok: true, profile: updated, shardCost: skin.shardCost };
  }

  // ============================================================================
  // Emeralds: Menu Black Market Conversions, Permanent Gear & Extraction
  // ============================================================================

  convertEmeralds(
    conversionId: EmeraldConversionId,
    count: number = 1,
  ):
    | {
        ok: true;
        profile: PlayerProfile;
        emeraldsSpent: number;
        rewardType: 'soulShards' | 'xp' | 'bloodKeys';
        rewardAmount: number;
      }
    | { ok: false; error: string } {
    const def = MENU_BLACK_MARKET_CONVERSIONS[conversionId];
    if (!def) {
      return { ok: false, error: 'Unknown Black Market conversion.' };
    }
    const safeCount = Math.floor(count);
    if (!Number.isFinite(safeCount) || safeCount <= 0) {
      return { ok: false, error: 'Conversion quantity must be at least 1.' };
    }
    const emeraldsSpent = def.emeraldCost * safeCount;
    const rewardAmount = def.rewardAmount * safeCount;
    const current = this.getProfile();
    if (current.emeralds < emeraldsSpent) {
      return { ok: false, error: 'Not enough Emeralds.' };
    }

    let nextSoulShards = current.soulShards;
    let nextBloodKeys = current.bloodKeys;
    let nextLevel = current.level;
    let nextXp = current.xp;
    let nextNightmareXp = current.nightmareXp;

    if (def.rewardType === 'soulShards') {
      nextSoulShards += rewardAmount;
    } else if (def.rewardType === 'bloodKeys') {
      nextBloodKeys += rewardAmount;
    } else if (def.rewardType === 'xp') {
      const normalized = normalizeLevelAndXp(current.level, current.xp + rewardAmount);
      nextLevel = normalized.level;
      nextXp = normalized.xp;
      nextNightmareXp = current.nightmareXp + rewardAmount;
    }

    const updated = this.saveProfile({
      ...current,
      emeralds: current.emeralds - emeraldsSpent,
      soulShards: nextSoulShards,
      bloodKeys: nextBloodKeys,
      level: nextLevel,
      xp: nextXp,
      nightmareXp: nextNightmareXp,
    });
    return {
      ok: true,
      profile: updated,
      emeraldsSpent,
      rewardType: def.rewardType,
      rewardAmount,
    };
  }

  buyBlackMarketGear(
    gearId: BlackMarketGearId,
  ): { ok: true; profile: PlayerProfile; emeraldCost: number } | { ok: false; error: string } {
    const gear = getBlackMarketGearById(gearId);
    if (!gear) {
      return { ok: false, error: 'Unknown Black Market gear.' };
    }
    const current = this.getProfile();
    if (current.unlockedGearIds.includes(gear.id)) {
      return { ok: false, error: `${gear.name} is already owned.` };
    }
    if (current.emeralds < gear.emeraldCost) {
      return { ok: false, error: 'Not enough Emeralds.' };
    }

    const updated = this.saveProfile({
      ...current,
      emeralds: current.emeralds - gear.emeraldCost,
      unlockedGearIds: [...current.unlockedGearIds, gear.id],
    });
    return { ok: true, profile: updated, emeraldCost: gear.emeraldCost };
  }

  equipBlackMarketGear(
    gearId: BlackMarketGearId,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const gear = getBlackMarketGearById(gearId);
    if (!gear) {
      return { ok: false, error: 'Unknown Black Market gear.' };
    }
    const current = this.getProfile();
    if (!current.unlockedGearIds.includes(gear.id)) {
      return { ok: false, error: `${gear.name} is locked.` };
    }

    const updated = this.saveProfile({
      ...current,
      equippedGear: {
        ...current.equippedGear,
        [gear.slot]: gear.id,
      },
    });
    return { ok: true, profile: updated };
  }

  unequipBlackMarketGearSlot(
    slot: BlackMarketGearSlot,
  ): { ok: true; profile: PlayerProfile } {
    const current = this.getProfile();
    const updated = this.saveProfile({
      ...current,
      equippedGear: {
        ...current.equippedGear,
        [slot]: null,
      },
    });
    return { ok: true, profile: updated };
  }

  applyMatchExtraction(
    input: MatchExtractionInput,
  ): { profile: PlayerProfile; extraction: MatchExtractionResult } {
    const current = this.getProfile();
    const extraction = resolveMatchExtraction(input);
    const updated = this.saveProfile({
      ...current,
      emeralds: current.emeralds + extraction.emeraldsBanked,
      soulShards: current.soulShards + extraction.soulShardsPersisted,
    });
    return { profile: updated, extraction };
  }

  equipLoadoutItem(
    itemId: string,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const item = getLoadoutItemById(itemId);
    if (!item) {
      return { ok: false, error: 'Unknown loadout item.' };
    }
    const current = this.getProfile();
    if (!current.unlockedLoadoutIds.includes(item.id)) {
      return { ok: false, error: 'Loadout item is locked.' };
    }

    const updated = this.saveProfile({
      ...current,
      equippedSurvivorPerk:
        item.slot === 'survivorPerk' ? item.id : current.equippedSurvivorPerk,
      equippedMonsterRelic:
        item.slot === 'monsterRelic' ? item.id : current.equippedMonsterRelic,
    });
    return { ok: true, profile: updated };
  }

  equipSurvivorPerk(
    perkId: string | null,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const current = this.getProfile();
    if (perkId === null) {
      return {
        ok: true,
        profile: this.saveProfile({ ...current, equippedSurvivorPerk: null }),
      };
    }
    const item = getLoadoutItemById(perkId);
    if (!item || item.slot !== 'survivorPerk') {
      return { ok: false, error: 'Invalid Survivor perk.' };
    }
    if (!current.unlockedLoadoutIds.includes(item.id)) {
      return { ok: false, error: 'Survivor perk is locked.' };
    }
    return {
      ok: true,
      profile: this.saveProfile({ ...current, equippedSurvivorPerk: item.id }),
    };
  }

  equipMonsterRelic(
    relicId: string | null,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const current = this.getProfile();
    if (relicId === null) {
      return {
        ok: true,
        profile: this.saveProfile({ ...current, equippedMonsterRelic: null }),
      };
    }
    const item = getLoadoutItemById(relicId);
    if (!item || item.slot !== 'monsterRelic') {
      return { ok: false, error: 'Invalid Monster relic.' };
    }
    if (!current.unlockedLoadoutIds.includes(item.id)) {
      return { ok: false, error: 'Monster relic is locked.' };
    }
    return {
      ok: true,
      profile: this.saveProfile({ ...current, equippedMonsterRelic: item.id }),
    };
  }

  unlockVictoryVaultItem(
    vaultItemId: string,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const item = getVictoryVaultItemById(vaultItemId);
    if (!item) {
      return { ok: false, error: 'Unknown Victory Vault item.' };
    }
    const current = this.getProfile();

    if (item.kind === 'contract' && current.unlockedContractIds.includes(item.targetId)) {
      return { ok: false, error: 'Contract already unlocked.' };
    }
    if (item.kind === 'prestige_tag' && current.unlockedCosmeticIds.includes(item.targetId)) {
      return { ok: false, error: 'Prestige tag already unlocked.' };
    }
    if (current.bloodKeys < item.bloodKeyCost) {
      return { ok: false, error: 'Not enough Blood Keys.' };
    }

    const updated = this.saveProfile({
      ...current,
      bloodKeys: current.bloodKeys - item.bloodKeyCost,
      unlockedContractIds:
        item.kind === 'contract'
          ? [...current.unlockedContractIds, item.targetId]
          : current.unlockedContractIds,
      unlockedCosmeticIds:
        item.kind === 'prestige_tag'
          ? [...current.unlockedCosmeticIds, item.targetId]
          : current.unlockedCosmeticIds,
    });
    return { ok: true, profile: updated };
  }

  equipCosmetic(
    category: CosmeticCategory,
    cosmeticId: string | null,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const current = this.getProfile();
    if (cosmeticId === null) {
      return {
        ok: true,
        profile: this.saveProfile({
          ...current,
          equippedCosmetics: {
            ...current.equippedCosmetics,
            [category]: null,
          },
        }),
      };
    }

    if (!current.unlockedCosmeticIds.includes(cosmeticId)) {
      return { ok: false, error: 'Cosmetic is locked.' };
    }

    if (category === 'prestigeTag') {
      const vaultTag = getVictoryVaultItemById(cosmeticId);
      if (!vaultTag || vaultTag.kind !== 'prestige_tag') {
        return { ok: false, error: 'Invalid prestige tag.' };
      }
    } else {
      const def = getNightmareCosmeticById(cosmeticId) ?? getSoulShardSkinById(cosmeticId);
      if (!def || def.category !== category) {
        return { ok: false, error: 'Cosmetic does not match slot.' };
      }
    }

    return {
      ok: true,
      profile: this.saveProfile({
        ...current,
        equippedCosmetics: {
          ...current.equippedCosmetics,
          [category]: cosmeticId,
        },
      }),
    };
  }

  activateBloodOffering(
    offeringId: BloodOfferingId = 'cursed_reroll_plus',
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const offering = BLOOD_OFFERINGS[offeringId];
    if (!offering) {
      return { ok: false, error: 'Unknown Blood Offering.' };
    }
    const current = this.getProfile();
    if (current.pendingBloodOffering !== null) {
      return { ok: false, error: 'A Blood Offering is already active.' };
    }
    if (current.bloodKeys < offering.bloodKeyCost) {
      return { ok: false, error: 'Not enough Blood Keys.' };
    }

    const updated = this.saveProfile({
      ...current,
      bloodKeys: current.bloodKeys - offering.bloodKeyCost,
      pendingBloodOffering: offering.id,
    });
    return { ok: true, profile: updated };
  }

  consumeBloodOffering(): { offeringId: BloodOfferingId | null; profile: PlayerProfile } {
    const current = this.getProfile();
    const offeringId = current.pendingBloodOffering;
    if (!offeringId) {
      return { offeringId: null, profile: current };
    }
    const updated = this.saveProfile({
      ...current,
      pendingBloodOffering: null,
    });
    return { offeringId, profile: updated };
  }

  recordMatchResult(
    result: MatchEndResult,
    riskStats?: Partial<MatchRiskStats>,
  ): {
    profile: PlayerProfile;
    summary: MatchXpSummary;
    metaRewards: PostMatchMetaSummary;
  } {
    const current = this.getProfile();
    const beforeLevel = current.level;
    const beforeXp = current.xp;
    const beforeXpRequired = getXpForNextLevel(beforeLevel);
    const beforeRankTitle = getRankTitle(beforeLevel);

    const { items, totalXp } = calculateMatchXp(result);
    const { level: afterLevel, xp: afterXp } = normalizeLevelAndXp(
      beforeLevel,
      beforeXp + totalXp,
    );
    const afterXpRequired = getXpForNextLevel(afterLevel);
    const afterRankTitle = getRankTitle(afterLevel);

    const winStreakBefore = current.winStreak;
    const winStreakAfter = result.won ? winStreakBefore + 1 : 0;
    const restorableWinStreak = result.won ? 0 : winStreakBefore;
    const bounty = getWinStreakBounty(winStreakAfter);

    const resolvedRisk = extractMatchRiskStats(result, riskStats);
    const extraction = resolveMatchExtraction({
      won: result.won,
      matchEmeralds: resolvedRisk.matchEmeralds ?? 0,
      lootedSoulShards: resolvedRisk.lootedSoulShards ?? 0,
    });
    const shardReward = calculateSoulShardsReward({
      survivalTimeSec: result.stats.time ?? 0,
      won: result.won,
      role: result.role,
      winStreak: winStreakAfter,
      ...resolvedRisk,
      lootedSoulShards: extraction.soulShardsPersisted,
    });
    const bloodKeysEarned = calculateBloodKeysReward(result.won, result.role);
    const nightmareXpEarned = calculateNightmareXpReward(result, winStreakAfter);

    const beforeNightmare = getNightmareProgress(current.nightmareXp);
    const nextNightmareXp = current.nightmareXp + nightmareXpEarned;
    const afterNightmare = getNightmareProgress(nextNightmareXp);

    const milestoneCosmetics = getUnlockedCosmeticsForLevel(afterNightmare.level).map(
      (c) => c.id,
    );
    const existingCosmetics = new Set(current.unlockedCosmeticIds);
    const newlyUnlockedCosmeticIds = milestoneCosmetics.filter(
      (id) => !existingCosmetics.has(id),
    );
    const unlockedCosmeticIds = Array.from(
      new Set([...current.unlockedCosmeticIds, ...milestoneCosmetics]),
    );

    const matchTimeSec = Math.max(0, Math.floor(result.stats.time ?? 0));
    const nights = Math.max(0, Math.floor(result.stats.nightsSurvived ?? 0));
    const zombies = Math.max(0, Math.floor(result.stats.zombiesKilled ?? 0));
    const dmg = Math.max(0, Math.round(result.stats.dmg ?? 0));

    const lastMatchRewards: LastMatchRewardSnapshot = {
      soulShards: shardReward.totalShards,
      bloodKeys: bloodKeysEarned,
      nightmareXp: nightmareXpEarned,
      xp: totalXp,
      emeraldsBanked: extraction.emeraldsBanked,
      emeraldsLost: extraction.emeraldsLost,
      lootedSoulShardsPersisted: extraction.soulShardsPersisted,
      doubled: false,
      won: result.won,
    };

    const updated = this.saveProfile({
      ...current,
      level: afterLevel,
      xp: afterXp,
      soulShards: current.soulShards + shardReward.totalShards,
      bloodKeys: current.bloodKeys + bloodKeysEarned,
      emeralds: current.emeralds + extraction.emeraldsBanked,
      nightmareXp: nextNightmareXp,
      winStreak: winStreakAfter,
      restorableWinStreak,
      unlockedCosmeticIds,
      lastMatchRewards,
      stats: {
        matchesPlayed: current.stats.matchesPlayed + 1,
        wins: current.stats.wins + (result.won ? 1 : 0),
        nightsSurvived: current.stats.nightsSurvived + nights,
        zombiesKilled: current.stats.zombiesKilled + zombies,
        totalDamageDealt: current.stats.totalDamageDealt + dmg,
        bestSurvivalTime: Math.max(current.stats.bestSurvivalTime, matchTimeSec),
      },
    });

    const summary: MatchXpSummary = {
      items,
      totalXp,
      beforeLevel,
      beforeXp,
      beforeXpRequired,
      beforeRankTitle,
      afterLevel,
      afterXp,
      afterXpRequired,
      afterRankTitle,
      leveledUp: afterLevel > beforeLevel,
      levelsGained: Math.max(0, afterLevel - beforeLevel),
      rankUnlocked: afterRankTitle !== beforeRankTitle,
    };

    const metaRewards: PostMatchMetaSummary = {
      soulShardsEarned: shardReward.totalShards,
      shardBreakdown: shardReward.items,
      bloodKeysEarned,
      emeraldsBanked: extraction.emeraldsBanked,
      emeraldsLost: extraction.emeraldsLost,
      lootedSoulShardsPersisted: extraction.soulShardsPersisted,
      nightmareXpEarned,
      beforeNightmare,
      afterNightmare,
      newlyUnlockedCosmeticIds,
      winStreakBefore,
      winStreakAfter,
      bounty,
      canKeepStreak: !result.won && winStreakBefore > 0,
      canDoubleRewards:
        shardReward.totalShards > 0 ||
        bloodKeysEarned > 0 ||
        nightmareXpEarned > 0 ||
        totalXp > 0,
    };

    return { profile: updated, summary, metaRewards };
  }

  applyPostMatchRewards(
    result: MatchEndResult,
    riskStats?: Partial<MatchRiskStats>,
  ): {
    profile: PlayerProfile;
    summary: MatchXpSummary;
    metaRewards: PostMatchMetaSummary;
  } {
    return this.recordMatchResult(result, riskStats);
  }

  keepStreak():
    | { ok: true; restoredStreak: number; profile: PlayerProfile }
    | { ok: false; error: string } {
    const current = this.getProfile();
    if (current.winStreak > 0 || current.restorableWinStreak <= 0) {
      return { ok: false, error: 'No broken win streak to restore.' };
    }
    const restoredStreak = current.restorableWinStreak;
    const updated = this.saveProfile({
      ...current,
      winStreak: restoredStreak,
      restorableWinStreak: 0,
    });
    return { ok: true, restoredStreak, profile: updated };
  }

  async keepStreakWithAd(): Promise<
    | { ok: true; restoredStreak: number; profile: PlayerProfile }
    | { ok: false; error: string }
  > {
    const current = this.getProfile();
    if (current.winStreak > 0 || current.restorableWinStreak <= 0) {
      return { ok: false, error: 'No broken win streak to restore.' };
    }
    const adCompleted = await requestRewardedAd('keep_streak');
    if (!adCompleted) {
      return { ok: false, error: 'Rewarded ad was not completed.' };
    }
    return this.keepStreak();
  }

  doubleLastMatchRewards():
    | {
        ok: true;
        profile: PlayerProfile;
        bonus: { soulShards: number; bloodKeys: number; nightmareXp: number; xp: number };
        newlyUnlockedCosmeticIds: string[];
      }
    | { ok: false; error: string } {
    const current = this.getProfile();
    const last = current.lastMatchRewards;
    if (!last) {
      return { ok: false, error: 'No recent match rewards to double.' };
    }
    if (last.doubled) {
      return { ok: false, error: 'Last match rewards have already been doubled.' };
    }

    const { level: nextLevel, xp: nextXp } = normalizeLevelAndXp(
      current.level,
      current.xp + last.xp,
    );
    const nextNightmareXp = current.nightmareXp + last.nightmareXp;
    const afterNightmare = getNightmareProgress(nextNightmareXp);
    const milestoneCosmetics = getUnlockedCosmeticsForLevel(afterNightmare.level).map(
      (c) => c.id,
    );
    const existingCosmetics = new Set(current.unlockedCosmeticIds);
    const newlyUnlockedCosmeticIds = milestoneCosmetics.filter(
      (id) => !existingCosmetics.has(id),
    );
    const unlockedCosmeticIds = Array.from(
      new Set([...current.unlockedCosmeticIds, ...milestoneCosmetics]),
    );

    const updated = this.saveProfile({
      ...current,
      level: nextLevel,
      xp: nextXp,
      soulShards: current.soulShards + last.soulShards,
      bloodKeys: current.bloodKeys + last.bloodKeys,
      nightmareXp: nextNightmareXp,
      unlockedCosmeticIds,
      lastMatchRewards: {
        ...last,
        doubled: true,
      },
    });

    return {
      ok: true,
      profile: updated,
      bonus: {
        soulShards: last.soulShards,
        bloodKeys: last.bloodKeys,
        nightmareXp: last.nightmareXp,
        xp: last.xp,
      },
      newlyUnlockedCosmeticIds,
    };
  }

  async doubleLastMatchRewardsWithAd(): Promise<
    | {
        ok: true;
        profile: PlayerProfile;
        bonus: { soulShards: number; bloodKeys: number; nightmareXp: number; xp: number };
        newlyUnlockedCosmeticIds: string[];
      }
    | { ok: false; error: string }
  > {
    const current = this.getProfile();
    if (!current.lastMatchRewards) {
      return { ok: false, error: 'No recent match rewards to double.' };
    }
    if (current.lastMatchRewards.doubled) {
      return { ok: false, error: 'Last match rewards have already been doubled.' };
    }
    const adCompleted = await requestRewardedAd('double_rewards');
    if (!adCompleted) {
      return { ok: false, error: 'Rewarded ad was not completed.' };
    }
    return this.doubleLastMatchRewards();
  }

  exportSaveCode(profile: PlayerProfile = this.getProfile()): string {
    const compact = {
      v: 1,
      c: profile.callsign,
      a: profile.avatarId,
      l: profile.level,
      x: profile.xp,
      s: [
        profile.stats.matchesPlayed,
        profile.stats.wins,
        profile.stats.nightsSurvived,
        profile.stats.zombiesKilled,
        profile.stats.totalDamageDealt,
        profile.stats.bestSurvivalTime,
      ],
      m: {
        ss: profile.soulShards,
        bk: profile.bloodKeys,
        em: profile.emeralds,
        nx: profile.nightmareXp,
        ws: profile.winStreak,
        ru: profile.roomUpgrades,
        ug: profile.unlockedGearIds,
        eg: profile.equippedGear,
        da: profile.dailyAdShards,
        uc: profile.unlockedContractIds,
        ul: profile.unlockedLoadoutIds,
        esp: profile.equippedSurvivorPerk,
        emr: profile.equippedMonsterRelic,
        uco: profile.unlockedCosmeticIds,
        ec: profile.equippedCosmetics,
        pbo: profile.pendingBloodOffering,
      },
    };
    return `${SAVE_CODE_PREFIX}${toBase64Utf8(JSON.stringify(compact))}`;
  }

  importSaveCode(
    rawCode: string,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      return { ok: false, error: 'Paste a save code first.' };
    }

    const payload = trimmed.startsWith(SAVE_CODE_PREFIX)
      ? trimmed.slice(SAVE_CODE_PREFIX.length)
      : trimmed;

    try {
      const jsonStr = fromBase64Utf8(payload);
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'Invalid save code format.' };
      }

      // Support both compact export format and full profile JSON
      let candidate: unknown = parsed;
      if (parsed.v === 1 && Array.isArray(parsed.s) && parsed.s.length >= 6) {
        const s = parsed.s as unknown[];
        const m =
          parsed.m && typeof parsed.m === 'object'
            ? (parsed.m as Record<string, unknown>)
            : null;
        candidate = {
          version: 1,
          callsign: parsed.c,
          avatarId: parsed.a,
          level: parsed.l,
          xp: parsed.x,
          stats: {
            matchesPlayed: s[0],
            wins: s[1],
            nightsSurvived: s[2],
            zombiesKilled: s[3],
            totalDamageDealt: s[4],
            bestSurvivalTime: s[5],
          },
          ...(m
            ? {
                soulShards: m.ss,
                bloodKeys: m.bk,
                emeralds: m.em,
                nightmareXp: m.nx,
                winStreak: m.ws,
                roomUpgrades: m.ru,
                unlockedGearIds: m.ug,
                equippedGear: m.eg,
                dailyAdShards: m.da,
                unlockedContractIds: m.uc,
                unlockedLoadoutIds: m.ul,
                equippedSurvivorPerk: m.esp,
                equippedMonsterRelic: m.emr,
                unlockedCosmeticIds: m.uco,
                equippedCosmetics: m.ec,
                pendingBloodOffering: m.pbo,
              }
            : {}),
        };
      } else if (parsed.version !== 1 || typeof parsed.callsign !== 'string') {
        return { ok: false, error: 'Unrecognized save code.' };
      }

      const valid = validateAndNormalizeProfile(candidate);
      if (!valid) {
        return { ok: false, error: 'Save data could not be verified.' };
      }

      const saved = this.saveProfile(valid);
      return { ok: true, profile: saved };
    } catch {
      return { ok: false, error: 'Corrupted or invalid save code.' };
    }
  }
}

export const accountStorageService = new AccountStorageService();
