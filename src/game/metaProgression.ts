import { CURSED_CONTRACTS, type ContractRarity, type CursedContract } from './cursedContracts';
import type { MatchEndResult, Role } from './types';

export type LoadoutSlot = 'survivorPerk' | 'monsterRelic';
export type LoadoutItemId = 'vulture' | 'night_owl' | 'bloodhound';
export type BloodOfferingId = 'cursed_reroll_plus';
export type CosmeticCategory = 'doorSkin' | 'bloodBaitTrail' | 'monsterAura' | 'prestigeTag';
export type RewardedAdReason = 'keep_streak' | 'double_rewards' | 'soul_shards_ad';

// ============================================================================
// Core Economy Types: Blood Keys, Gacha Crates, Room Upgrades, Skins & Emeralds
// ============================================================================

export type CardRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type PurchasableCardRarity = 'rare' | 'epic' | 'legendary';
export type GachaCrateId = 'wooden' | 'iron' | 'blood';

export type RoomUpgradeItemId = 'bed' | 'door';
export type RoomUpgradeLevels = Record<RoomUpgradeItemId, number>;

export type EmeraldConversionId =
  | 'emerald_to_shards'
  | 'emerald_to_xp'
  | 'emerald_to_blood_key';

export type BlackMarketGearSlot = 'weapon' | 'wearable';
export type BlackMarketGearId = 'speed_boots' | 'armored_vest' | 'shotgun' | 'rifle';

export interface EquippedBlackMarketGear {
  weapon: BlackMarketGearId | null;
  wearable: BlackMarketGearId | null;
}

export interface GachaCrateDef {
  id: GachaCrateId;
  name: string;
  bloodKeyCost: number;
  odds: Record<CardRarity, number>;
  description: string;
  accentColor: string;
}

export interface GachaRollResult {
  crateId: GachaCrateId;
  bloodKeyCost: number;
  rolledRarity: CardRarity;
  card: CursedContract;
  isDuplicate: boolean;
  duplicateSoulShards: number;
}

export interface RoomUpgradeTierDef {
  targetLevel: number;
  shardCost: number;
  requiredAccountLevel: number;
}

export interface RoomUpgradeItemDef {
  id: RoomUpgradeItemId;
  name: string;
  description: string;
  maxLevel: number;
  accentColor: string;
}

export interface RoomUpgradeNextInfo {
  currentLevel: number;
  maxLevel: number;
  maxAllowedByAccount: number;
  nextLevel: number | null;
  shardCost: number | null;
  requiredAccountLevel: number | null;
  cappedByMaxLevel: boolean;
  cappedByAccountLevel: boolean;
  canUpgrade: boolean;
}

export interface SoulShardSkinDef {
  id: string;
  name: string;
  category: Exclude<CosmeticCategory, 'prestigeTag'>;
  shardCost: number;
  accentColor: string;
  styleTag: string;
  description: string;
}

export interface SoulShardIapPackDef {
  id: string;
  name: string;
  shards: number;
  priceUsd: string;
  bonusLabel?: string;
  placeholder: true;
}

export interface EmeraldConversionDef {
  id: EmeraldConversionId;
  label: string;
  emeraldCost: number;
  rewardType: 'soulShards' | 'xp' | 'bloodKeys';
  rewardAmount: number;
  description: string;
}

export interface BlackMarketGearDef {
  id: BlackMarketGearId;
  name: string;
  slot: BlackMarketGearSlot;
  emeraldCost: number;
  summary: string;
  stats: {
    moveSpeedMult?: number;
    maxHpMult?: number;
    weaponProfile?: 'shotgun' | 'rifle';
    closeDmgBonus?: boolean;
    knockback?: boolean;
    rapidFire?: boolean;
  };
  accentColor: string;
}

export interface MatchExtractionInput {
  won: boolean;
  matchEmeralds: number;
  lootedSoulShards: number;
}

export interface MatchExtractionResult {
  emeraldsBanked: number;
  emeraldsLost: number;
  soulShardsPersisted: number;
}

export interface MatchRiskStats {
  lootCratesOpened: number;
  bloodBaitOrbsThrown: number;
  doorBreachesOrKills: number;
  matchEmeralds?: number;
  lootedSoulShards?: number;
}

export interface SoulShardsCalculationInput extends Partial<MatchRiskStats> {
  survivalTimeSec: number;
  won: boolean;
  role: Role;
  winStreak?: number;
}

export interface SoulShardsBreakdownItem {
  id:
    | 'survival'
    | 'loot_crates'
    | 'blood_bait'
    | 'breaches_kills'
    | 'victory_bonus'
    | 'streak_bonus'
    | 'in_match_loot';
  label: string;
  countLabel: string;
  shards: number;
}

export interface SoulShardsRewardResult {
  items: SoulShardsBreakdownItem[];
  baseShards: number;
  lootedShards: number;
  streakBonusShards: number;
  totalShards: number;
}

export interface LoadoutItemDef {
  id: LoadoutItemId;
  name: string;
  role: Role;
  slot: LoadoutSlot;
  shardCost: number;
  summary: string;
  effectTag: string;
  accentColor: string;
}

export interface VictoryVaultItemDef {
  id: string;
  name: string;
  kind: 'contract' | 'prestige_tag';
  targetId: string;
  bloodKeyCost: number;
  description: string;
  accentColor: string;
}

export interface BloodOfferingDef {
  id: BloodOfferingId;
  name: string;
  bloodKeyCost: number;
  description: string;
  minRarity: 'rare';
}

export interface NightmareCosmeticDef {
  id: string;
  name: string;
  category: Exclude<CosmeticCategory, 'prestigeTag'>;
  unlockLevel: number;
  accentColor: string;
  styleTag: string;
  description: string;
}

export interface NightmareLevelProgress {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  xpForNextLevel: number;
  progress01: number;
}

export interface WinStreakBounty {
  winStreak: number;
  isFlameStreak: boolean;
  isBountyActive: boolean;
  shardMult: number;
  xpMult: number;
  bloodKeyMult: number;
  badgeLabel: string | null;
}

// ============================================================================
// Layer 1: Soul Shards (Match Payouts, Watch Ad, IAP Placeholder, Room Upgrades, Skins)
// ============================================================================

export const SOUL_SHARD_VALUES = {
  LOSS_MIN: 15,
  LOSS_MAX: 25,
  LOSS_FULL_SURVIVAL_SEC: 180,
  WIN_MIN: 70,
  WIN_MAX: 100,
  WATCH_AD_REWARD: 40,
  WATCH_AD_DAILY_LIMIT: 5,
} as const;

export const SOUL_SHARD_ALLOWED_USES = ['room_upgrade', 'skin'] as const;

/**
 * Character gear & weapons are strictly excluded from Soul Shard purchases.
 * Permanent character gear is exclusively unlocked via Emeralds in the Menu Black Market.
 */
export const LOADOUT_CATALOG: readonly LoadoutItemDef[] = [] as const;

const LOADOUT_MAP = new Map<string, LoadoutItemDef>(LOADOUT_CATALOG.map((item) => [item.id, item]));

export function getLoadoutItemById(id: string): LoadoutItemDef | null {
  return LOADOUT_MAP.get(id) ?? null;
}

export function getLoadoutItemsForRole(role: Role): LoadoutItemDef[] {
  return LOADOUT_CATALOG.filter((item) => item.role === role);
}

export const ROOM_UPGRADE_MAX_LEVEL = 5;

export const ROOM_UPGRADE_TIERS: readonly RoomUpgradeTierDef[] = [
  { targetLevel: 2, shardCost: 150, requiredAccountLevel: 2 },
  { targetLevel: 3, shardCost: 400, requiredAccountLevel: 4 },
  { targetLevel: 4, shardCost: 900, requiredAccountLevel: 7 },
  { targetLevel: 5, shardCost: 1800, requiredAccountLevel: 10 },
] as const;

export const ROOM_UPGRADE_CATALOG: readonly RoomUpgradeItemDef[] = [
  {
    id: 'bed',
    name: 'Starting Bed',
    description: 'Permanently increases starting Bed level inside your room.',
    maxLevel: ROOM_UPGRADE_MAX_LEVEL,
    accentColor: '#38bdf8',
  },
  {
    id: 'door',
    name: 'Starting Door',
    description: 'Permanently increases starting Door level and fortification.',
    maxLevel: ROOM_UPGRADE_MAX_LEVEL,
    accentColor: '#f59e0b',
  },
] as const;

const ROOM_UPGRADE_MAP = new Map<RoomUpgradeItemId, RoomUpgradeItemDef>(
  ROOM_UPGRADE_CATALOG.map((item) => [item.id, item]),
);

export function getRoomUpgradeItemById(id: string): RoomUpgradeItemDef | null {
  return ROOM_UPGRADE_MAP.get(id as RoomUpgradeItemId) ?? null;
}

export function getRoomUpgradeTier(targetLevel: number): RoomUpgradeTierDef | null {
  for (let i = 0; i < ROOM_UPGRADE_TIERS.length; i++) {
    if (ROOM_UPGRADE_TIERS[i].targetLevel === targetLevel) {
      return ROOM_UPGRADE_TIERS[i];
    }
  }
  return null;
}

/**
 * Highest starting room-item level permitted for a given player account level.
 * Strictly capped by BOTH player account level AND max Level 5 AND tier account gates.
 */
export function getRoomUpgradeMaxAllowedLevel(accountLevel: number): number {
  const safeAccountLv = Math.max(1, Math.floor(accountLevel));
  let maxAllowed = 1;
  for (let i = 0; i < ROOM_UPGRADE_TIERS.length; i++) {
    const tier = ROOM_UPGRADE_TIERS[i];
    if (
      tier.targetLevel <= ROOM_UPGRADE_MAX_LEVEL &&
      tier.targetLevel <= safeAccountLv &&
      safeAccountLv >= tier.requiredAccountLevel
    ) {
      maxAllowed = tier.targetLevel;
    }
  }
  return Math.min(ROOM_UPGRADE_MAX_LEVEL, safeAccountLv, maxAllowed);
}

export function getNextRoomUpgradeInfo(
  currentItemLevel: number,
  accountLevel: number,
  soulShards: number = Number.POSITIVE_INFINITY,
): RoomUpgradeNextInfo {
  const safeCurrent = Math.max(1, Math.min(ROOM_UPGRADE_MAX_LEVEL, Math.floor(currentItemLevel)));
  const safeAccount = Math.max(1, Math.floor(accountLevel));
  const maxAllowedByAccount = getRoomUpgradeMaxAllowedLevel(safeAccount);

  if (safeCurrent >= ROOM_UPGRADE_MAX_LEVEL) {
    return {
      currentLevel: safeCurrent,
      maxLevel: ROOM_UPGRADE_MAX_LEVEL,
      maxAllowedByAccount,
      nextLevel: null,
      shardCost: null,
      requiredAccountLevel: null,
      cappedByMaxLevel: true,
      cappedByAccountLevel: false,
      canUpgrade: false,
    };
  }

  const nextLevel = safeCurrent + 1;
  const tier = getRoomUpgradeTier(nextLevel);
  if (!tier) {
    return {
      currentLevel: safeCurrent,
      maxLevel: ROOM_UPGRADE_MAX_LEVEL,
      maxAllowedByAccount,
      nextLevel: null,
      shardCost: null,
      requiredAccountLevel: null,
      cappedByMaxLevel: true,
      cappedByAccountLevel: false,
      canUpgrade: false,
    };
  }

  const requiredAccountLevel = Math.max(nextLevel, tier.requiredAccountLevel);
  const cappedByAccountLevel = safeAccount < requiredAccountLevel || nextLevel > maxAllowedByAccount;
  const canUpgrade = !cappedByAccountLevel && soulShards >= tier.shardCost;

  return {
    currentLevel: safeCurrent,
    maxLevel: ROOM_UPGRADE_MAX_LEVEL,
    maxAllowedByAccount,
    nextLevel,
    shardCost: tier.shardCost,
    requiredAccountLevel,
    cappedByMaxLevel: false,
    cappedByAccountLevel,
    canUpgrade,
  };
}

export const SOUL_SHARD_SKINS: readonly SoulShardSkinDef[] = [
  {
    id: 'skin_door_ironclad',
    name: 'Ironclad Barricade',
    category: 'doorSkin',
    shardCost: 250,
    accentColor: '#94a3b8',
    styleTag: 'ironclad_barricade',
    description: 'Riveted steel door finish purchased with Soul Shards.',
  },
  {
    id: 'skin_trail_ashen_spark',
    name: 'Ashen Spark Trail',
    category: 'bloodBaitTrail',
    shardCost: 300,
    accentColor: '#fb923c',
    styleTag: 'ashen_spark',
    description: 'Smoldering cinder ribbon behind thrown Blood Bait orbs.',
  },
  {
    id: 'skin_aura_crimson_mist',
    name: 'Crimson Mist Aura',
    category: 'monsterAura',
    shardCost: 450,
    accentColor: '#f43f5e',
    styleTag: 'crimson_mist',
    description: 'Blood-red mist shroud trailing the Monster.',
  },
] as const;

const SOUL_SHARD_SKIN_MAP = new Map<string, SoulShardSkinDef>(
  SOUL_SHARD_SKINS.map((skin) => [skin.id, skin]),
);

export function getSoulShardSkinById(id: string): SoulShardSkinDef | null {
  return SOUL_SHARD_SKIN_MAP.get(id) ?? null;
}

export const SOUL_SHARD_IAP_PACKS: readonly SoulShardIapPackDef[] = [
  {
    id: 'iap_shards_500',
    name: 'Handful of Shards',
    shards: 500,
    priceUsd: '$1.99',
    placeholder: true,
  },
  {
    id: 'iap_shards_1500',
    name: 'Crypt Casket',
    shards: 1500,
    priceUsd: '$4.99',
    bonusLabel: '+15% VALUE',
    placeholder: true,
  },
  {
    id: 'iap_shards_4000',
    name: 'Nightmare Hoard',
    shards: 4000,
    priceUsd: '$9.99',
    bonusLabel: 'BEST VALUE',
    placeholder: true,
  },
] as const;

export function getSoulShardIapPackById(id: string): SoulShardIapPackDef | null {
  for (let i = 0; i < SOUL_SHARD_IAP_PACKS.length; i++) {
    if (SOUL_SHARD_IAP_PACKS[i].id === id) return SOUL_SHARD_IAP_PACKS[i];
  }
  return null;
}

export function extractMatchRiskStats(
  result: MatchEndResult,
  overrides?: Partial<MatchRiskStats>,
): MatchRiskStats {
  const defaultKills = Math.max(0, Math.floor(result.stats.kills ?? 0));
  return {
    lootCratesOpened: Math.max(0, Math.floor(overrides?.lootCratesOpened ?? 0)),
    bloodBaitOrbsThrown: Math.max(0, Math.floor(overrides?.bloodBaitOrbsThrown ?? 0)),
    doorBreachesOrKills: Math.max(0, Math.floor(overrides?.doorBreachesOrKills ?? defaultKills)),
    matchEmeralds: Math.max(0, Math.floor(overrides?.matchEmeralds ?? 0)),
    lootedSoulShards: Math.max(0, Math.floor(overrides?.lootedSoulShards ?? 0)),
  };
}

/**
 * Computes Soul Shards earned from a completed match:
 * - Loss: 15–25 scaled strictly by survival time
 * - Win: 70–100 scaled by survival time & active play
 * - Plus any in-match looted Soul Shards (persisted even on death)
 */
export function calculateSoulShardsReward(
  input: SoulShardsCalculationInput,
): SoulShardsRewardResult {
  const survivalSec = Math.max(0, Math.floor(input.survivalTimeSec));
  const crates = Math.max(0, Math.floor(input.lootCratesOpened ?? 0));
  const baits = Math.max(0, Math.floor(input.bloodBaitOrbsThrown ?? 0));
  const breachesOrKills = Math.max(0, Math.floor(input.doorBreachesOrKills ?? 0));
  const lootedShards = Math.max(0, Math.floor(input.lootedSoulShards ?? 0));

  const survivalRatio = Math.max(
    0,
    Math.min(1, survivalSec / SOUL_SHARD_VALUES.LOSS_FULL_SURVIVAL_SEC),
  );

  let baseShards: number;
  const items: SoulShardsBreakdownItem[] = [];

  if (input.won) {
    const survivalBonus = Math.round(survivalRatio * 15);
    const activeBonus = Math.min(15, crates * 4 + baits * 3 + breachesOrKills * 5);
    const bonus = Math.min(
      SOUL_SHARD_VALUES.WIN_MAX - SOUL_SHARD_VALUES.WIN_MIN,
      survivalBonus + activeBonus,
    );
    baseShards = SOUL_SHARD_VALUES.WIN_MIN + bonus;

    items.push({
      id: 'victory_bonus',
      label: 'Victory Payout',
      countLabel: `${survivalSec}s survived`,
      shards: baseShards,
    });
  } else {
    const survivalBonus = Math.round(
      survivalRatio * (SOUL_SHARD_VALUES.LOSS_MAX - SOUL_SHARD_VALUES.LOSS_MIN),
    );
    baseShards = SOUL_SHARD_VALUES.LOSS_MIN + survivalBonus;

    items.push({
      id: 'survival',
      label: 'Survival Payout',
      countLabel: `${survivalSec}s`,
      shards: baseShards,
    });
  }

  if (lootedShards > 0) {
    items.push({
      id: 'in_match_loot',
      label: 'In-Match Looted Shards',
      countLabel: 'Kept on death',
      shards: lootedShards,
    });
  }

  return {
    items,
    baseShards,
    lootedShards,
    streakBonusShards: 0,
    totalShards: baseShards + lootedShards,
  };
}

// ============================================================================
// Layer 2: Blood Keys, Direct Card Buy, 3 Gacha Crates, Duplicate Conversion
// ============================================================================

export const BLOOD_KEY_BASE_REWARD = 1;
export const BLOOD_KEY_WIN_REWARDS: Record<Role, number> = {
  survivor: 1,
  monster: 2,
} as const;

export const BLOOD_OFFERING_COST = 1;

export const DIRECT_CARD_BLOOD_KEY_PRICES: Record<PurchasableCardRarity, number> = {
  rare: 100,
  epic: 150,
  legendary: 200,
} as const;

export const DUPLICATE_CARD_SHARD_CONVERSION: Record<CardRarity, number> = {
  common: 20,
  rare: 45,
  epic: 75,
  legendary: 100,
} as const;

export const GACHA_CRATES: Record<GachaCrateId, GachaCrateDef> = {
  wooden: {
    id: 'wooden',
    name: 'Wooden Crate',
    bloodKeyCost: 1,
    odds: { common: 84, rare: 15, epic: 0.9, legendary: 0.1 },
    description: 'Basic Cursed Contract crate (84% Common, 15% Rare, 0.9% Epic, 0.1% Legendary).',
    accentColor: '#b45309',
  },
  iron: {
    id: 'iron',
    name: 'Iron Crate',
    bloodKeyCost: 5,
    odds: { common: 45, rare: 42, epic: 11, legendary: 2 },
    description: 'Reinforced crate with boosted Rare & Epic odds (45% C / 42% R / 11% E / 2% L).',
    accentColor: '#94a3b8',
  },
  blood: {
    id: 'blood',
    name: 'Blood Crate',
    bloodKeyCost: 10,
    odds: { common: 0, rare: 62, epic: 30, legendary: 8 },
    description: 'Zero Commons — guaranteed Rare+ contract (62% Rare, 30% Epic, 8% Legendary).',
    accentColor: '#e11d48',
  },
} as const;

export const GACHA_CRATE_LIST: readonly GachaCrateDef[] = [
  GACHA_CRATES.wooden,
  GACHA_CRATES.iron,
  GACHA_CRATES.blood,
] as const;

export function mapContractRarityToCardRarity(rarity: ContractRarity | CardRarity): CardRarity {
  switch (rarity) {
    case 'common':
    case 'uncommon':
      return 'common';
    case 'rare':
      return 'rare';
    case 'very_rare':
    case 'epic':
      return 'epic';
    case 'legendary':
      return 'legendary';
  }
}

export function getDirectCardBloodKeyPrice(rarity: ContractRarity | CardRarity): number | null {
  const mapped = mapContractRarityToCardRarity(rarity);
  if (mapped === 'common') return null;
  return DIRECT_CARD_BLOOD_KEY_PRICES[mapped];
}

export function getDuplicateCardShardValue(rarity: ContractRarity | CardRarity): number {
  const mapped = mapContractRarityToCardRarity(rarity);
  return DUPLICATE_CARD_SHARD_CONVERSION[mapped];
}

export function rollGachaRarity(
  crateId: GachaCrateId,
  rng: () => number = Math.random,
): CardRarity {
  const crate = GACHA_CRATES[crateId];
  const roll = Math.max(0, Math.min(99.999999, rng() * 100));
  const order: readonly CardRarity[] = ['common', 'rare', 'epic', 'legendary'];
  let acc = 0;
  for (let i = 0; i < order.length; i++) {
    const rarity = order[i];
    acc += crate.odds[rarity];
    if (roll < acc && crate.odds[rarity] > 0) {
      return rarity;
    }
  }
  return 'legendary';
}

export function rollGachaCrate(
  crateId: GachaCrateId,
  unlockedContractIds: readonly string[],
  rng: () => number = Math.random,
): GachaRollResult {
  const crate = GACHA_CRATES[crateId];
  const rolledRarity = rollGachaRarity(crateId, rng);
  const matching = CURSED_CONTRACTS.filter(
    (c) => mapContractRarityToCardRarity(c.rarity) === rolledRarity,
  );
  const pool = matching.length > 0 ? matching : CURSED_CONTRACTS;
  const pickIdx = Math.min(pool.length - 1, Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length));
  const card = pool[pickIdx];

  const isDuplicate = card.unlockedByDefault || unlockedContractIds.includes(card.id);
  const duplicateSoulShards = isDuplicate ? getDuplicateCardShardValue(rolledRarity) : 0;

  return {
    crateId,
    bloodKeyCost: crate.bloodKeyCost,
    rolledRarity,
    card,
    isDuplicate,
    duplicateSoulShards,
  };
}

export const BLOOD_OFFERINGS: Record<BloodOfferingId, BloodOfferingDef> = {
  cursed_reroll_plus: {
    id: 'cursed_reroll_plus',
    name: 'Blood Offering',
    bloodKeyCost: BLOOD_OFFERING_COST,
    description: 'Burn 1 Blood Key pre-match to guarantee at least a Rare+ Cursed Contract.',
    minRarity: 'rare',
  },
} as const;

export const VICTORY_VAULT_ITEMS: readonly VictoryVaultItemDef[] = [
  {
    id: 'vault_pact_of_the_abyss',
    name: 'Pact of the Abyss',
    kind: 'contract',
    targetId: 'pact_of_the_abyss',
    bloodKeyCost: DIRECT_CARD_BLOOD_KEY_PRICES.legendary,
    description: 'Unlock Legendary Contract (+$450 Cash & +50% DMG, fragile doors).',
    accentColor: '#f59e0b',
  },
  {
    id: 'prestige_blood_marked',
    name: 'Blood Marked',
    kind: 'prestige_tag',
    targetId: 'prestige_blood_marked',
    bloodKeyCost: 2,
    description: 'Crimson prestige nameplate tag forged in the Victory Vault.',
    accentColor: '#ef4444',
  },
  {
    id: 'prestige_apex_prey',
    name: 'Apex Prey',
    kind: 'prestige_tag',
    targetId: 'prestige_apex_prey',
    bloodKeyCost: 4,
    description: 'Gilded survivor prestige tag awarded to relentless escapees.',
    accentColor: '#eab308',
  },
  {
    id: 'prestige_nightmare_sovereign',
    name: 'Nightmare Sovereign',
    kind: 'prestige_tag',
    targetId: 'prestige_nightmare_sovereign',
    bloodKeyCost: 6,
    description: 'Abyssal prestige title reserved for streak hunters.',
    accentColor: '#c084fc',
  },
] as const;

const VICTORY_VAULT_MAP = new Map<string, VictoryVaultItemDef>(
  VICTORY_VAULT_ITEMS.map((item) => [item.id, item]),
);

export function getVictoryVaultItemById(id: string): VictoryVaultItemDef | null {
  return VICTORY_VAULT_MAP.get(id) ?? null;
}

/**
 * Win rewards: Survivor win = 1 Blood Key, Monster win = 2 Blood Keys, Loss = 0.
 */
export function calculateBloodKeysReward(
  won: boolean,
  roleOrLegacyStreak: Role | number = 'survivor',
): number {
  if (!won) return 0;
  const role: Role = roleOrLegacyStreak === 'monster' ? 'monster' : 'survivor';
  return BLOOD_KEY_WIN_REWARDS[role];
}

// ============================================================================
// Layer 3: Emeralds, Menu Black Market Conversions, Permanent Gear & Extraction
// ============================================================================

export const BLACK_MARKET_MAX_EQUIPPED_SLOTS = 2;

export const MENU_BLACK_MARKET_CONVERSIONS: Record<EmeraldConversionId, EmeraldConversionDef> = {
  emerald_to_shards: {
    id: 'emerald_to_shards',
    label: '1 Emerald → 50 Soul Shards',
    emeraldCost: 1,
    rewardType: 'soulShards',
    rewardAmount: 50,
    description: 'Exchange 1 banked Emerald for 50 Soul Shards.',
  },
  emerald_to_xp: {
    id: 'emerald_to_xp',
    label: '1 Emerald → 60 XP',
    emeraldCost: 1,
    rewardType: 'xp',
    rewardAmount: 60,
    description: 'Exchange 1 banked Emerald for 60 Account XP.',
  },
  emerald_to_blood_key: {
    id: 'emerald_to_blood_key',
    label: '4 Emeralds → 1 Blood Key',
    emeraldCost: 4,
    rewardType: 'bloodKeys',
    rewardAmount: 1,
    description: 'Exchange 4 banked Emeralds for 1 Blood Key.',
  },
} as const;

export const MENU_BLACK_MARKET_CONVERSION_LIST: readonly EmeraldConversionDef[] = [
  MENU_BLACK_MARKET_CONVERSIONS.emerald_to_shards,
  MENU_BLACK_MARKET_CONVERSIONS.emerald_to_xp,
  MENU_BLACK_MARKET_CONVERSIONS.emerald_to_blood_key,
] as const;

export const BLACK_MARKET_GEAR_CATALOG: readonly BlackMarketGearDef[] = [
  {
    id: 'speed_boots',
    name: 'Speed Boots',
    slot: 'wearable',
    emeraldCost: 15,
    summary: '+10% movement speed.',
    stats: { moveSpeedMult: 1.1 },
    accentColor: '#38bdf8',
  },
  {
    id: 'armored_vest',
    name: 'Armored Vest',
    slot: 'wearable',
    emeraldCost: 20,
    summary: '+30% max HP.',
    stats: { maxHpMult: 1.3 },
    accentColor: '#10b981',
  },
  {
    id: 'shotgun',
    name: 'Shotgun',
    slot: 'weapon',
    emeraldCost: 35,
    summary: 'High close-range damage + knockback.',
    stats: { weaponProfile: 'shotgun', closeDmgBonus: true, knockback: true },
    accentColor: '#f59e0b',
  },
  {
    id: 'rifle',
    name: 'Rifle',
    slot: 'weapon',
    emeraldCost: 50,
    summary: 'Rapid-fire sustained damage.',
    stats: { weaponProfile: 'rifle', rapidFire: true },
    accentColor: '#e11d48',
  },
] as const;

const BLACK_MARKET_GEAR_MAP = new Map<string, BlackMarketGearDef>(
  BLACK_MARKET_GEAR_CATALOG.map((item) => [item.id, item]),
);

export function getBlackMarketGearById(id: string): BlackMarketGearDef | null {
  return BLACK_MARKET_GEAR_MAP.get(id) ?? null;
}

export function getBlackMarketGearBySlot(slot: BlackMarketGearSlot): BlackMarketGearDef[] {
  return BLACK_MARKET_GEAR_CATALOG.filter((item) => item.slot === slot);
}

/**
 * Extraction rule:
 * - Match Emeralds bank to main menu ONLY on Victory (lost on death/defeat).
 * - Soul Shards looted in-match ALWAYS persist even on death.
 */
export function resolveMatchExtraction(input: MatchExtractionInput): MatchExtractionResult {
  const safeEmeralds = Math.max(0, Math.floor(input.matchEmeralds));
  const safeShards = Math.max(0, Math.floor(input.lootedSoulShards));
  return {
    emeraldsBanked: input.won ? safeEmeralds : 0,
    emeraldsLost: input.won ? 0 : safeEmeralds,
    soulShardsPersisted: safeShards,
  };
}

// ============================================================================
// Nightmare XP Curve & Cosmetic Milestones (Every 3-5 Levels)
// ============================================================================

export const NIGHTMARE_COSMETIC_MILESTONES: readonly NightmareCosmeticDef[] = [
  {
    id: 'door_rusted_iron',
    name: 'Rusted Iron Door',
    category: 'doorSkin',
    unlockLevel: 3,
    accentColor: '#b45309',
    styleTag: 'rusted_iron',
    description: 'Weathered iron barricade plates with heavy rivets.',
  },
  {
    id: 'trail_crimson_embers',
    name: 'Crimson Embers Trail',
    category: 'bloodBaitTrail',
    unlockLevel: 6,
    accentColor: '#ef4444',
    styleTag: 'crimson_embers',
    description: 'Glowing ember sparks trailing behind thrown Blood Bait orbs.',
  },
  {
    id: 'aura_void_smoke',
    name: 'Void Smoke Aura',
    category: 'monsterAura',
    unlockLevel: 10,
    accentColor: '#6366f1',
    styleTag: 'void_smoke',
    description: 'Coiling dark mist enveloping the Monster in the corridor.',
  },
  {
    id: 'door_obsidian_vault',
    name: 'Obsidian Vault Door',
    category: 'doorSkin',
    unlockLevel: 14,
    accentColor: '#38bdf8',
    styleTag: 'obsidian_vault',
    description: 'Reinforced obsidian bulkhead etched with ward runes.',
  },
  {
    id: 'trail_ichor_wisp',
    name: 'Ichor Wisp Trail',
    category: 'bloodBaitTrail',
    unlockLevel: 18,
    accentColor: '#10b981',
    styleTag: 'ichor_wisp',
    description: 'Spectral emerald wisps lingering along Blood Bait arcs.',
  },
  {
    id: 'aura_blood_eclipse',
    name: 'Blood Eclipse Aura',
    category: 'monsterAura',
    unlockLevel: 22,
    accentColor: '#dc2626',
    styleTag: 'blood_eclipse',
    description: 'Crimson eclipse halo pulsing around high-level stalkers.',
  },
  {
    id: 'door_bone_cathedral',
    name: 'Bone Cathedral Door',
    category: 'doorSkin',
    unlockLevel: 27,
    accentColor: '#e2e8f0',
    styleTag: 'bone_cathedral',
    description: 'Pale ossuary lattice reinforced for final-night stands.',
  },
  {
    id: 'aura_abyssal_crown',
    name: 'Abyssal Crown Aura',
    category: 'monsterAura',
    unlockLevel: 32,
    accentColor: '#f59e0b',
    styleTag: 'abyssal_crown',
    description: 'Gilded abyssal sigils orbiting the apex predator.',
  },
] as const;

const COSMETIC_MAP = new Map<string, NightmareCosmeticDef>(
  NIGHTMARE_COSMETIC_MILESTONES.map((c) => [c.id, c]),
);

export function getNightmareCosmeticById(id: string): NightmareCosmeticDef | null {
  return COSMETIC_MAP.get(id) ?? null;
}

export function getNightmareXpForNextLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  return Math.round(140 * Math.pow(safeLv, 1.25));
}

export function getNightmareProgress(totalXpInput: number): NightmareLevelProgress {
  const totalXp = Math.max(0, Math.floor(totalXpInput));
  let level = 1;
  let remaining = totalXp;
  let guard = 0;

  while (level < 999 && guard < 1000) {
    const req = getNightmareXpForNextLevel(level);
    if (remaining < req) {
      return {
        level,
        totalXp,
        currentLevelXp: remaining,
        xpForNextLevel: req,
        progress01: req > 0 ? Math.min(1, remaining / req) : 1,
      };
    }
    remaining -= req;
    level += 1;
    guard += 1;
  }

  const maxReq = getNightmareXpForNextLevel(level);
  return {
    level,
    totalXp,
    currentLevelXp: remaining,
    xpForNextLevel: maxReq,
    progress01: 1,
  };
}

export function getUnlockedCosmeticsForLevel(level: number): NightmareCosmeticDef[] {
  const safeLv = Math.max(1, Math.floor(level));
  return NIGHTMARE_COSMETIC_MILESTONES.filter((c) => safeLv >= c.unlockLevel);
}

export function calculateNightmareXpReward(
  result: MatchEndResult,
  winStreakAfterMatch: number = 0,
): number {
  const survivalSec = Math.max(0, Math.floor(result.stats.time ?? 0));
  const nights = Math.max(0, Math.floor(result.stats.nightsSurvived ?? 0));
  const kills = Math.max(0, Math.floor(result.stats.kills ?? 0));
  const zombies = Math.max(0, Math.floor(result.stats.zombiesKilled ?? 0));

  const base =
    Math.floor(survivalSec / 5) * 3 +
    nights * 35 +
    (result.role === 'monster' ? kills * 45 : zombies * 20) +
    (result.won ? 100 : 25);

  const bounty = getWinStreakBounty(winStreakAfterMatch);
  return Math.round(base * (result.won ? bounty.xpMult : 1));
}

// ============================================================================
// Win Streak Bounty, Daily Date Helper, Rewarded Ad & IAP Placeholders
// ============================================================================

export function getWinStreakBounty(winStreakInput: number): WinStreakBounty {
  const winStreak = Math.max(0, Math.floor(winStreakInput));
  const isFlameStreak = winStreak >= 2;
  const isBountyActive = winStreak >= 3;

  return {
    winStreak,
    isFlameStreak,
    isBountyActive,
    shardMult: 1.0,
    xpMult: isBountyActive ? 1.35 : isFlameStreak ? 1.15 : 1.0,
    bloodKeyMult: 1,
    badgeLabel: isBountyActive ? 'BOUNTY ACTIVE' : isFlameStreak ? 'FLAME STREAK' : null,
  };
}

export function getUtcDateKey(now: number = Date.now()): string {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const REWARDED_AD_DURATION_MS = 1200;

export function requestRewardedAd(_reason: RewardedAdReason): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(true);
    }, REWARDED_AD_DURATION_MS);
  });
}

export function requestSoulShardIapPlaceholder(
  packId: string,
): Promise<{ ok: false; status: 'placeholder'; pack: SoulShardIapPackDef | null; message: string }> {
  const pack = getSoulShardIapPackById(packId);
  return Promise.resolve({
    ok: false,
    status: 'placeholder',
    pack,
    message: pack
      ? `Store billing placeholder for ${pack.name} (${pack.shards} Soul Shards, ${pack.priceUsd}).`
      : 'Unknown Soul Shard IAP pack.',
  });
}
