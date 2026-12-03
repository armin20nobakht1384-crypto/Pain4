import {
  DEFAULT_MONSTER_RACE_ID,
  getRaceAbilityBySlot,
  isValidMonsterRaceId,
  type MonsterRaceId,
} from './monsterRaces';

export const MONSTER_MAX_LEVEL = 10;

export const MONSTER_PROGRESSION_STORAGE_KEY = 'yna_monster_progression_v1';

/**
 * Returns true if the given race ability slot (0..2) is unlocked at `monsterLevel`.
 * Ability 1 (index 0) unlocks at Lv 1; Abilities 2 & 3 use each ability's configurable `unlockLevel` (default Lv 3 & Lv 6).
 */
export function isRaceAbilityUnlocked(
  raceId: MonsterRaceId,
  abilityIndex: number,
  monsterLevel: number,
): boolean {
  const ability = getRaceAbilityBySlot(raceId, abilityIndex);
  if (!ability) return false;
  const lv = Math.max(1, Math.min(MONSTER_MAX_LEVEL, Math.floor(monsterLevel)));
  return lv >= ability.unlockLevel;
}

/**
 * Cumulative Nightmare XP required to reach Monster Menu Levels 1..10.
 * Earned exclusively through Monster matches or Monster Black Market XP packs.
 */
export const MONSTER_LEVEL_XP_THRESHOLDS: readonly number[] = [
  0, // Lv 1
  150, // Lv 2
  360, // Lv 3 (3 Slots · +15% Rarity)
  650, // Lv 4
  1020, // Lv 5
  1480, // Lv 6 (4 Slots · +30% Rarity)
  2050, // Lv 7
  2750, // Lv 8
  3600, // Lv 9 (5 Slots · +45% Rarity)
  4600, // Lv 10 (MAX)
] as const;

export interface MonsterLevelMilestone {
  minLevel: number;
  maxLevel: number;
  skillSlotCap: 2 | 3 | 4 | 5;
  rarityUpgradeBonusPct: 0 | 15 | 30 | 45;
  title: string;
}

export const MONSTER_LEVEL_MILESTONES: readonly MonsterLevelMilestone[] = [
  { minLevel: 1, maxLevel: 2, skillSlotCap: 2, rarityUpgradeBonusPct: 0, title: 'Feral Stalker' },
  { minLevel: 3, maxLevel: 5, skillSlotCap: 3, rarityUpgradeBonusPct: 15, title: 'Bloodfiend' },
  { minLevel: 6, maxLevel: 8, skillSlotCap: 4, rarityUpgradeBonusPct: 30, title: 'Dread Warden' },
  { minLevel: 9, maxLevel: 10, skillSlotCap: 5, rarityUpgradeBonusPct: 45, title: 'Lord of Night' },
] as const;

export function getMonsterSkillSlotCap(level: number): 2 | 3 | 4 | 5 {
  const lv = Math.max(1, Math.min(MONSTER_MAX_LEVEL, Math.floor(level)));
  if (lv >= 9) return 5;
  if (lv >= 6) return 4;
  if (lv >= 3) return 3;
  return 2;
}

export function getMonsterRarityUpgradeBonus(level: number): 0 | 15 | 30 | 45 {
  const lv = Math.max(1, Math.min(MONSTER_MAX_LEVEL, Math.floor(level)));
  if (lv >= 9) return 45;
  if (lv >= 6) return 30;
  if (lv >= 3) return 15;
  return 0;
}

export function getMonsterRankTitle(level: number): string {
  const lv = Math.max(1, Math.min(MONSTER_MAX_LEVEL, Math.floor(level)));
  for (let i = MONSTER_LEVEL_MILESTONES.length - 1; i >= 0; i--) {
    const m = MONSTER_LEVEL_MILESTONES[i];
    if (lv >= m.minLevel) return m.title;
  }
  return MONSTER_LEVEL_MILESTONES[0].title;
}

export interface MonsterLevelProgress {
  level: number;
  maxLevel: number;
  totalXp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progressPct: number;
  isMaxLevel: boolean;
  skillSlotCap: 2 | 3 | 4 | 5;
  rarityUpgradeBonusPct: 0 | 15 | 30 | 45;
  rankTitle: string;
  nextUnlockLevel: number | null;
  nextUnlockSummary: string | null;
}

export function getMonsterLevelProgress(nightmareXp: number): MonsterLevelProgress {
  const totalXp = Math.max(0, Math.floor(Number.isFinite(nightmareXp) ? nightmareXp : 0));
  let level = 1;
  for (let i = 1; i < MONSTER_LEVEL_XP_THRESHOLDS.length; i++) {
    if (totalXp >= MONSTER_LEVEL_XP_THRESHOLDS[i]) {
      level = i + 1;
    } else {
      break;
    }
  }
  level = Math.max(1, Math.min(MONSTER_MAX_LEVEL, level));

  const isMaxLevel = level >= MONSTER_MAX_LEVEL;
  const floorXp = MONSTER_LEVEL_XP_THRESHOLDS[level - 1] ?? 0;
  const ceilXp = isMaxLevel
    ? MONSTER_LEVEL_XP_THRESHOLDS[MONSTER_MAX_LEVEL - 1]
    : MONSTER_LEVEL_XP_THRESHOLDS[level];

  const xpIntoLevel = isMaxLevel ? ceilXp - floorXp : Math.max(0, totalXp - floorXp);
  const xpForNextLevel = isMaxLevel ? Math.max(1, ceilXp - floorXp) : Math.max(1, ceilXp - floorXp);
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.max(0, Math.round((xpIntoLevel / xpForNextLevel) * 100)));

  let nextUnlockLevel: number | null = null;
  let nextUnlockSummary: string | null = null;
  for (const milestone of MONSTER_LEVEL_MILESTONES) {
    if (milestone.minLevel > level) {
      nextUnlockLevel = milestone.minLevel;
      nextUnlockSummary = `Lv.${milestone.minLevel} unlocks ${milestone.skillSlotCap} Slots & +${milestone.rarityUpgradeBonusPct}% Rarity`;
      break;
    }
  }

  return {
    level,
    maxLevel: MONSTER_MAX_LEVEL,
    totalXp,
    xpIntoLevel,
    xpForNextLevel,
    progressPct,
    isMaxLevel,
    skillSlotCap: getMonsterSkillSlotCap(level),
    rarityUpgradeBonusPct: getMonsterRarityUpgradeBonus(level),
    rankTitle: getMonsterRankTitle(level),
    nextUnlockLevel,
    nextUnlockSummary,
  };
}

export type MonsterSkinId =
  | 'crimson_stalker'
  | 'obsidian_reaper'
  | 'ashen_wraith'
  | 'abyssal_overlord';

export interface MonsterSkinDefinition {
  id: MonsterSkinId;
  name: string;
  description: string;
  emeraldCost: number;
  bodyColor: string;
  accentColor: string;
  glowColor: string;
  /** Optional future sprite sheet or portrait asset path hook */
  spritePath?: string;
}

export const MONSTER_SKINS: readonly MonsterSkinDefinition[] = [
  {
    id: 'crimson_stalker',
    name: 'Crimson Stalker',
    description: 'Blood-soaked classic predator silhouette.',
    emeraldCost: 0,
    bodyColor: '#991b1b',
    accentColor: '#f43f5e',
    glowColor: 'rgba(244, 63, 94, 0.35)',
  },
  {
    id: 'obsidian_reaper',
    name: 'Obsidian Reaper',
    description: 'Volcanic black carapace cracked with molten ember veins.',
    emeraldCost: 6,
    bodyColor: '#18181b',
    accentColor: '#f97316',
    glowColor: 'rgba(249, 115, 22, 0.38)',
  },
  {
    id: 'ashen_wraith',
    name: 'Ashen Wraith',
    description: 'Cinder-bleached horror shrouded in blood eclipse rings.',
    emeraldCost: 12,
    bodyColor: '#3f3f46',
    accentColor: '#fb7185',
    glowColor: 'rgba(251, 113, 133, 0.35)',
  },
  {
    id: 'abyssal_overlord',
    name: 'Abyssal Overlord',
    description: 'Crowned hellfire monarch forged from devoured souls.',
    emeraldCost: 20,
    bodyColor: '#450a0a',
    accentColor: '#facc15',
    glowColor: 'rgba(250, 204, 21, 0.34)',
  },
] as const;

export type MonsterBlackMarketCategory = 'nightmare_xp' | 'blood_keys' | 'skin';

export interface MonsterBlackMarketItem {
  id: string;
  category: MonsterBlackMarketCategory;
  name: string;
  description: string;
  emeraldCost: number;
  nightmareXpAmount?: number;
  bloodKeysAmount?: number;
  skinId?: MonsterSkinId;
  /** Optional future asset path hook */
  spritePath?: string;
}

export const MONSTER_BLACK_MARKET_CATALOG: readonly MonsterBlackMarketItem[] = [
  {
    id: 'monster_xp_ember',
    category: 'nightmare_xp',
    name: 'Ember Essence',
    description: 'Absorb +120 Nightmare XP toward higher skill slot caps.',
    emeraldCost: 2,
    nightmareXpAmount: 120,
  },
  {
    id: 'monster_xp_blood_vial',
    category: 'nightmare_xp',
    name: 'Blood Chalice',
    description: 'Absorb +350 Nightmare XP to accelerate Monster rank.',
    emeraldCost: 5,
    nightmareXpAmount: 350,
  },
  {
    id: 'monster_xp_abyss_core',
    category: 'nightmare_xp',
    name: 'Abyssal Heart',
    description: 'Absorb +800 Nightmare XP from concentrated nightmare energy.',
    emeraldCost: 10,
    nightmareXpAmount: 800,
  },
  {
    id: 'monster_key_single',
    category: 'blood_keys',
    name: '1 Blood Key',
    description: 'Forge 1 Blood Key from devoured survivor Emeralds.',
    emeraldCost: 3,
    bloodKeysAmount: 1,
  },
  {
    id: 'monster_key_bundle',
    category: 'blood_keys',
    name: '5 Blood Keys',
    description: 'Bulk-forge 5 Blood Keys at a discount.',
    emeraldCost: 12,
    bloodKeysAmount: 5,
  },
  ...MONSTER_SKINS.filter((skin) => skin.emeraldCost > 0).map(
    (skin): MonsterBlackMarketItem => ({
      id: `monster_skin_${skin.id}`,
      category: 'skin',
      name: skin.name,
      description: skin.description,
      emeraldCost: skin.emeraldCost,
      skinId: skin.id,
      spritePath: skin.spritePath,
    }),
  ),
] as const;

export function getMonsterSkinById(id: string): MonsterSkinDefinition | undefined {
  return MONSTER_SKINS.find((skin) => skin.id === id);
}

export function getMonsterBlackMarketItemById(id: string): MonsterBlackMarketItem | undefined {
  return MONSTER_BLACK_MARKET_CATALOG.find((item) => item.id === id);
}

export interface MonsterProgressionState {
  version: 1;
  nightmareXp: number;
  monsterMatchesPlayed: number;
  monsterWins: number;
  unlockedSkinIds: MonsterSkinId[];
  equippedSkinId: MonsterSkinId;
  selectedRaceId: MonsterRaceId;
  updatedAt: number;
}

export function createDefaultMonsterProgressionState(): MonsterProgressionState {
  return {
    version: 1,
    nightmareXp: 0,
    monsterMatchesPlayed: 0,
    monsterWins: 0,
    unlockedSkinIds: ['crimson_stalker'],
    equippedSkinId: 'crimson_stalker',
    selectedRaceId: DEFAULT_MONSTER_RACE_ID,
    updatedAt: Date.now(),
  };
}

function sanitizeMonsterProgressionState(raw: unknown): MonsterProgressionState {
  const base = createDefaultMonsterProgressionState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<MonsterProgressionState>;
  const validSkinIds = new Set<MonsterSkinId>(MONSTER_SKINS.map((s) => s.id));

  const unlockedSet = new Set<MonsterSkinId>(['crimson_stalker']);
  if (Array.isArray(obj.unlockedSkinIds)) {
    for (const sid of obj.unlockedSkinIds) {
      if (typeof sid === 'string' && validSkinIds.has(sid as MonsterSkinId)) {
        unlockedSet.add(sid as MonsterSkinId);
      }
    }
  }
  const unlockedSkinIds = Array.from(unlockedSet);
  const equippedSkinId: MonsterSkinId =
    typeof obj.equippedSkinId === 'string' && unlockedSet.has(obj.equippedSkinId as MonsterSkinId)
      ? (obj.equippedSkinId as MonsterSkinId)
      : 'crimson_stalker';
  const selectedRaceId: MonsterRaceId = isValidMonsterRaceId(obj.selectedRaceId)
    ? obj.selectedRaceId
    : DEFAULT_MONSTER_RACE_ID;

  return {
    version: 1,
    nightmareXp: Math.max(0, Math.floor(Number(obj.nightmareXp) || 0)),
    monsterMatchesPlayed: Math.max(0, Math.floor(Number(obj.monsterMatchesPlayed) || 0)),
    monsterWins: Math.max(0, Math.floor(Number(obj.monsterWins) || 0)),
    unlockedSkinIds,
    equippedSkinId,
    selectedRaceId,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
  };
}

export interface MonsterMatchXpInput {
  won: boolean;
  survivorsKilled: number;
  doorsBreached: number;
}

export function calculateMonsterMatchNightmareXp(input: MonsterMatchXpInput): number {
  const baseParticipation = 45;
  const winBonus = input.won ? 95 : 0;
  const killBonus = Math.max(0, Math.floor(input.survivorsKilled)) * 28;
  const breachBonus = Math.max(0, Math.floor(input.doorsBreached)) * 12;
  return baseParticipation + winBonus + killBonus + breachBonus;
}

export interface MonsterBlackMarketPurchaseResult {
  ok: boolean;
  reason?: string;
  item?: MonsterBlackMarketItem;
  emeraldCost: number;
  nightmareXpGranted: number;
  bloodKeysGranted: number;
  skinUnlockedId?: MonsterSkinId;
  state: MonsterProgressionState;
}

class MonsterProgressionStore {
  private memoryFallback: MonsterProgressionState | null = null;

  private loadRaw(): string | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(MONSTER_PROGRESSION_STORAGE_KEY);
      }
    } catch {
      // Fall back to in-memory store
    }
    return null;
  }

  private saveRaw(serialized: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MONSTER_PROGRESSION_STORAGE_KEY, serialized);
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  getState(): MonsterProgressionState {
    const raw = this.loadRaw();
    if (raw) {
      try {
        const parsed = sanitizeMonsterProgressionState(JSON.parse(raw));
        this.memoryFallback = parsed;
        return parsed;
      } catch {
        // Recover cleanly from corrupt JSON
      }
    }
    if (this.memoryFallback) {
      return { ...this.memoryFallback, unlockedSkinIds: [...this.memoryFallback.unlockedSkinIds] };
    }
    const created = createDefaultMonsterProgressionState();
    this.memoryFallback = created;
    return created;
  }

  saveState(next: MonsterProgressionState): MonsterProgressionState {
    const clean = sanitizeMonsterProgressionState({
      ...next,
      updatedAt: Date.now(),
    });
    this.memoryFallback = clean;
    this.saveRaw(JSON.stringify(clean));
    return clean;
  }

  resetState(): MonsterProgressionState {
    const fresh = createDefaultMonsterProgressionState();
    return this.saveState(fresh);
  }

  /**
   * Awards Nightmare XP earned strictly from Monster matches.
   */
  recordMonsterMatchResult(input: MonsterMatchXpInput): {
    xpEarned: number;
    before: MonsterLevelProgress;
    after: MonsterLevelProgress;
    state: MonsterProgressionState;
  } {
    const current = this.getState();
    const before = getMonsterLevelProgress(current.nightmareXp);
    const xpEarned = calculateMonsterMatchNightmareXp(input);
    const next = this.saveState({
      ...current,
      nightmareXp: current.nightmareXp + xpEarned,
      monsterMatchesPlayed: current.monsterMatchesPlayed + 1,
      monsterWins: current.monsterWins + (input.won ? 1 : 0),
    });
    const after = getMonsterLevelProgress(next.nightmareXp);
    return { xpEarned, before, after, state: next };
  }

  equipSkin(skinId: MonsterSkinId): { ok: boolean; state: MonsterProgressionState } {
    const current = this.getState();
    if (!current.unlockedSkinIds.includes(skinId)) {
      return { ok: false, state: current };
    }
    const next = this.saveState({
      ...current,
      equippedSkinId: skinId,
    });
    return { ok: true, state: next };
  }

  selectRace(raceId: MonsterRaceId): { ok: boolean; state: MonsterProgressionState } {
    const current = this.getState();
    if (!isValidMonsterRaceId(raceId)) {
      return { ok: false, state: current };
    }
    const next = this.saveState({
      ...current,
      selectedRaceId: raceId,
    });
    return { ok: true, state: next };
  }

  /**
   * Validates and applies Monster Black Market purchases against the player's current Emerald balance.
   * Caller is responsible for deducting `emeraldCost` and adding `bloodKeysGranted` on the shared profile.
   */
  purchaseBlackMarketItem(
    itemId: string,
    currentEmeralds: number,
  ): MonsterBlackMarketPurchaseResult {
    const current = this.getState();
    const item = getMonsterBlackMarketItemById(itemId);
    if (!item) {
      return {
        ok: false,
        reason: 'Unknown Monster Black Market item.',
        emeraldCost: 0,
        nightmareXpGranted: 0,
        bloodKeysGranted: 0,
        state: current,
      };
    }

    if (item.category === 'skin' && item.skinId && current.unlockedSkinIds.includes(item.skinId)) {
      return {
        ok: false,
        reason: 'Skin already owned.',
        item,
        emeraldCost: 0,
        nightmareXpGranted: 0,
        bloodKeysGranted: 0,
        state: current,
      };
    }

    if (currentEmeralds < item.emeraldCost) {
      return {
        ok: false,
        reason: `Requires ${item.emeraldCost} Emeralds.`,
        item,
        emeraldCost: 0,
        nightmareXpGranted: 0,
        bloodKeysGranted: 0,
        state: current,
      };
    }

    if (item.category === 'nightmare_xp') {
      const xpGain = item.nightmareXpAmount ?? 0;
      const next = this.saveState({
        ...current,
        nightmareXp: current.nightmareXp + xpGain,
      });
      return {
        ok: true,
        item,
        emeraldCost: item.emeraldCost,
        nightmareXpGranted: xpGain,
        bloodKeysGranted: 0,
        state: next,
      };
    }

    if (item.category === 'blood_keys') {
      const keysGain = item.bloodKeysAmount ?? 0;
      return {
        ok: true,
        item,
        emeraldCost: item.emeraldCost,
        nightmareXpGranted: 0,
        bloodKeysGranted: keysGain,
        state: current,
      };
    }

    if (item.category === 'skin' && item.skinId) {
      const next = this.saveState({
        ...current,
        unlockedSkinIds: [...current.unlockedSkinIds, item.skinId],
        equippedSkinId: item.skinId,
      });
      return {
        ok: true,
        item,
        emeraldCost: item.emeraldCost,
        nightmareXpGranted: 0,
        bloodKeysGranted: 0,
        skinUnlockedId: item.skinId,
        state: next,
      };
    }

    return {
      ok: false,
      reason: 'Unsupported catalog item.',
      item,
      emeraldCost: 0,
      nightmareXpGranted: 0,
      bloodKeysGranted: 0,
      state: current,
    };
  }
}

export const monsterProgressionService = new MonsterProgressionStore();
