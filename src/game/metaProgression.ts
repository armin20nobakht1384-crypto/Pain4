import type { MatchEndResult, Role } from './types';

export type LoadoutSlot = 'survivorPerk' | 'monsterRelic';
export type LoadoutItemId = 'vulture' | 'night_owl' | 'bloodhound';
export type BloodOfferingId = 'cursed_reroll_plus';
export type CosmeticCategory = 'doorSkin' | 'bloodBaitTrail' | 'monsterAura' | 'prestigeTag';
export type RewardedAdReason = 'keep_streak' | 'double_rewards';

export interface MatchRiskStats {
  lootCratesOpened: number;
  bloodBaitOrbsThrown: number;
  doorBreachesOrKills: number;
}

export interface SoulShardsCalculationInput extends Partial<MatchRiskStats> {
  survivalTimeSec: number;
  won: boolean;
  role: Role;
  winStreak?: number;
}

export interface SoulShardsBreakdownItem {
  id: 'survival' | 'loot_crates' | 'blood_bait' | 'breaches_kills' | 'victory_bonus' | 'streak_bonus';
  label: string;
  countLabel: string;
  shards: number;
}

export interface SoulShardsRewardResult {
  items: SoulShardsBreakdownItem[];
  baseShards: number;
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
// Layer 1: Soul Shards & 1-Slot Loadout
// ============================================================================

export const SOUL_SHARD_VALUES = {
  SURVIVAL_INTERVAL_SEC: 15,
  PER_SURVIVAL_INTERVAL: 4,
  VICTORY_BONUS: 20,
  LOOT_CRATE: 15,
  BLOOD_BAIT_ORB: 10,
  DOOR_BREACH_OR_KILL: 20,
} as const;

export const LOADOUT_CATALOG: readonly LoadoutItemDef[] = [
  {
    id: 'vulture',
    name: 'Vulture',
    role: 'survivor',
    slot: 'survivorPerk',
    shardCost: 120,
    summary: '+25% Woods crate cash & bonus Soul Shards per crate opened.',
    effectTag: 'WOODS_LOOT_BOOST',
    accentColor: '#f59e0b',
  },
  {
    id: 'night_owl',
    name: 'Night Owl',
    role: 'survivor',
    slot: 'survivorPerk',
    shardCost: 160,
    summary: '+12% move speed in the Woods & wider night sight radius.',
    effectTag: 'NIGHT_SIGHT_SPEED',
    accentColor: '#38bdf8',
  },
  {
    id: 'bloodhound',
    name: 'Bloodhound',
    role: 'monster',
    slot: 'monsterRelic',
    shardCost: 180,
    summary: 'Tracks wounded prey trails & reduces Dash cooldown by 12%.',
    effectTag: 'HUNTER_SCENT_DASH',
    accentColor: '#ef4444',
  },
] as const;

const LOADOUT_MAP = new Map<string, LoadoutItemDef>(LOADOUT_CATALOG.map((item) => [item.id, item]));

export function getLoadoutItemById(id: string): LoadoutItemDef | null {
  return LOADOUT_MAP.get(id) ?? null;
}

export function getLoadoutItemsForRole(role: Role): LoadoutItemDef[] {
  return LOADOUT_CATALOG.filter((item) => item.role === role);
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
  };
}

export function calculateSoulShardsReward(
  input: SoulShardsCalculationInput,
): SoulShardsRewardResult {
  const survivalSec = Math.max(0, Math.floor(input.survivalTimeSec));
  const crates = Math.max(0, Math.floor(input.lootCratesOpened ?? 0));
  const baits = Math.max(0, Math.floor(input.bloodBaitOrbsThrown ?? 0));
  const breachesOrKills = Math.max(0, Math.floor(input.doorBreachesOrKills ?? 0));

  const survivalIntervals = Math.floor(survivalSec / SOUL_SHARD_VALUES.SURVIVAL_INTERVAL_SEC);
  const survivalShards = survivalIntervals * SOUL_SHARD_VALUES.PER_SURVIVAL_INTERVAL;
  const crateShards = crates * SOUL_SHARD_VALUES.LOOT_CRATE;
  const baitShards = baits * SOUL_SHARD_VALUES.BLOOD_BAIT_ORB;
  const breachKillShards = breachesOrKills * SOUL_SHARD_VALUES.DOOR_BREACH_OR_KILL;
  const victoryShards = input.won ? SOUL_SHARD_VALUES.VICTORY_BONUS : 0;

  const baseShards =
    survivalShards + crateShards + baitShards + breachKillShards + victoryShards;

  const bounty = getWinStreakBounty(input.winStreak ?? 0);
  const streakBonusShards =
    input.won && bounty.shardMult > 1 ? Math.round(baseShards * (bounty.shardMult - 1)) : 0;

  const items: SoulShardsBreakdownItem[] = [
    {
      id: 'survival',
      label: 'Survival Time',
      countLabel: `${survivalSec}s`,
      shards: survivalShards,
    },
    {
      id: 'loot_crates',
      label: 'Woods Loot Crates',
      countLabel: `${crates} opened`,
      shards: crateShards,
    },
    {
      id: 'blood_bait',
      label: 'Blood Bait Orbs',
      countLabel: `${baits} thrown`,
      shards: baitShards,
    },
    {
      id: 'breaches_kills',
      label: input.role === 'monster' ? 'Door Breaches & Kills' : 'Breaches / Slays',
      countLabel: `${breachesOrKills}`,
      shards: breachKillShards,
    },
    {
      id: 'victory_bonus',
      label: 'Victory Bonus',
      countLabel: input.won ? 'Won' : 'Defeated',
      shards: victoryShards,
    },
  ];

  if (streakBonusShards > 0) {
    items.push({
      id: 'streak_bonus',
      label: 'Win Streak Bounty',
      countLabel: `${bounty.winStreak}W`,
      shards: streakBonusShards,
    });
  }

  return {
    items,
    baseShards,
    streakBonusShards,
    totalShards: baseShards + streakBonusShards,
  };
}

// ============================================================================
// Layer 2: Blood Keys, Victory Vault & Blood Offering
// ============================================================================

export const BLOOD_KEY_BASE_REWARD = 1;
export const BLOOD_OFFERING_COST = 1;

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
    bloodKeyCost: 2,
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

export function calculateBloodKeysReward(won: boolean, winStreakAfterMatch: number): number {
  if (!won) return 0;
  const bounty = getWinStreakBounty(winStreakAfterMatch);
  return BLOOD_KEY_BASE_REWARD * bounty.bloodKeyMult;
}

// ============================================================================
// Layer 3: Nightmare XP Curve & Cosmetic Milestones (Every 3-5 Levels)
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
// Win Streak Bounty & Rewarded Ad Stub
// ============================================================================

export function getWinStreakBounty(winStreakInput: number): WinStreakBounty {
  const winStreak = Math.max(0, Math.floor(winStreakInput));
  const isFlameStreak = winStreak >= 2;
  const isBountyActive = winStreak >= 3;

  return {
    winStreak,
    isFlameStreak,
    isBountyActive,
    shardMult: isBountyActive ? 1.5 : isFlameStreak ? 1.25 : 1.0,
    xpMult: isBountyActive ? 1.35 : isFlameStreak ? 1.15 : 1.0,
    bloodKeyMult: isBountyActive ? 2 : 1,
    badgeLabel: isBountyActive
      ? 'BOUNTY ACTIVE · 2X KEYS'
      : isFlameStreak
        ? 'FLAME STREAK'
        : null,
  };
}

export const REWARDED_AD_DURATION_MS = 1200;

export function requestRewardedAd(_reason: RewardedAdReason): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(true);
    }, REWARDED_AD_DURATION_MS);
  });
}
