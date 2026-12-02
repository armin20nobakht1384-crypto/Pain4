export type ContractRarity = 'common' | 'uncommon' | 'rare' | 'very_rare' | 'legendary';

export type ContractAuraStyle = 'smoke' | 'ember' | 'frost' | 'lightning' | 'abyss';

export interface ContractRarityMeta {
  id: ContractRarity;
  label: string;
  weight: number;
  accentColor: string;
  auraStyle: ContractAuraStyle;
}

export interface ContractModifiers {
  startCashBonus: number;
  incomeMult: number;
  moveSpeedMult: number;
  doorHpMult: number;
  damageMult: number;
}

export type ContractUnlockCurrency = 'soulShards' | 'bloodKeys';

export interface CursedContract {
  id: string;
  name: string;
  rarity: ContractRarity;
  boonText: string;
  curseText: string;
  modifiers: ContractModifiers;
  unlockedByDefault: boolean;
  unlockCurrency?: ContractUnlockCurrency;
  unlockCost?: number;
  imageKey?: string;
  sfxKey?: string;
}

export interface DrawContractsOptions {
  unlockedIds?: readonly string[];
  guaranteeRarePlus?: boolean;
  rng?: () => number;
}

export const CONTRACT_RARITIES: Record<ContractRarity, ContractRarityMeta> = {
  common: {
    id: 'common',
    label: 'COMMON',
    weight: 42,
    accentColor: '#94a3b8',
    auraStyle: 'smoke',
  },
  uncommon: {
    id: 'uncommon',
    label: 'UNCOMMON',
    weight: 28,
    accentColor: '#34d399',
    auraStyle: 'ember',
  },
  rare: {
    id: 'rare',
    label: 'RARE',
    weight: 17,
    accentColor: '#38bdf8',
    auraStyle: 'frost',
  },
  very_rare: {
    id: 'very_rare',
    label: 'VERY RARE',
    weight: 9,
    accentColor: '#c084fc',
    auraStyle: 'lightning',
  },
  legendary: {
    id: 'legendary',
    label: 'LEGENDARY',
    weight: 4,
    accentColor: '#f59e0b',
    auraStyle: 'abyss',
  },
} as const;

export const CURSED_CONTRACTS: readonly CursedContract[] = [
  {
    id: 'iron_nerves',
    name: 'Iron Nerves',
    rarity: 'common',
    boonText: '+$60 Starting Cash',
    curseText: '-10% Move Speed',
    modifiers: {
      startCashBonus: 60,
      incomeMult: 1,
      moveSpeedMult: 0.9,
      doorHpMult: 1,
      damageMult: 1,
    },
    unlockedByDefault: true,
    imageKey: 'contract_iron_nerves',
    sfxKey: 'contract_common',
  },
  {
    id: 'glass_barricade',
    name: 'Glass Barricade',
    rarity: 'common',
    boonText: '+25% Income',
    curseText: '-20% Door HP',
    modifiers: {
      startCashBonus: 0,
      incomeMult: 1.25,
      moveSpeedMult: 1,
      doorHpMult: 0.8,
      damageMult: 1,
    },
    unlockedByDefault: true,
    imageKey: 'contract_glass_barricade',
    sfxKey: 'contract_common',
  },
  {
    id: 'scavengers_greed',
    name: "Scavenger's Greed",
    rarity: 'uncommon',
    boonText: '+$110 Starting Cash',
    curseText: '-15% Door HP',
    modifiers: {
      startCashBonus: 110,
      incomeMult: 1,
      moveSpeedMult: 1,
      doorHpMult: 0.85,
      damageMult: 1,
    },
    unlockedByDefault: true,
    imageKey: 'contract_scavengers_greed',
    sfxKey: 'contract_uncommon',
  },
  {
    id: 'adrenaline_rush',
    name: 'Adrenaline Rush',
    rarity: 'uncommon',
    boonText: '+18% Move Speed',
    curseText: '-15% Income',
    modifiers: {
      startCashBonus: 0,
      incomeMult: 0.85,
      moveSpeedMult: 1.18,
      doorHpMult: 1,
      damageMult: 1,
    },
    unlockedByDefault: true,
    imageKey: 'contract_adrenaline_rush',
    sfxKey: 'contract_uncommon',
  },
  {
    id: 'blood_turrets',
    name: 'Blood Turrets',
    rarity: 'rare',
    boonText: '+30% Turret & Shotgun DMG',
    curseText: '-20% Door HP',
    modifiers: {
      startCashBonus: 0,
      incomeMult: 1,
      moveSpeedMult: 1,
      doorHpMult: 0.8,
      damageMult: 1.3,
    },
    unlockedByDefault: false,
    unlockCurrency: 'soulShards',
    unlockCost: 140,
    imageKey: 'contract_blood_turrets',
    sfxKey: 'contract_rare',
  },
  {
    id: 'overtime_printer',
    name: 'Overtime Printer',
    rarity: 'rare',
    boonText: '+45% Income',
    curseText: '-12% Move Speed',
    modifiers: {
      startCashBonus: 0,
      incomeMult: 1.45,
      moveSpeedMult: 0.88,
      doorHpMult: 1,
      damageMult: 1,
    },
    unlockedByDefault: false,
    unlockCurrency: 'soulShards',
    unlockCost: 160,
    imageKey: 'contract_overtime_printer',
    sfxKey: 'contract_rare',
  },
  {
    id: 'vault_gambler',
    name: 'Vault Gambler',
    rarity: 'very_rare',
    boonText: '+$220 Cash & +20% DMG',
    curseText: '-30% Door HP',
    modifiers: {
      startCashBonus: 220,
      incomeMult: 1,
      moveSpeedMult: 1,
      doorHpMult: 0.7,
      damageMult: 1.2,
    },
    unlockedByDefault: false,
    unlockCurrency: 'soulShards',
    unlockCost: 240,
    imageKey: 'contract_vault_gambler',
    sfxKey: 'contract_very_rare',
  },
  {
    id: 'pact_of_the_abyss',
    name: 'Pact of the Abyss',
    rarity: 'legendary',
    boonText: '+$450 Cash & +50% DMG',
    curseText: '-45% Door HP & -12% Move Speed',
    modifiers: {
      startCashBonus: 450,
      incomeMult: 1,
      moveSpeedMult: 0.88,
      doorHpMult: 0.55,
      damageMult: 1.5,
    },
    unlockedByDefault: false,
    unlockCurrency: 'bloodKeys',
    unlockCost: 2,
    imageKey: 'contract_pact_of_the_abyss',
    sfxKey: 'contract_legendary',
  },
] as const;

const CONTRACT_MAP = new Map<string, CursedContract>(CURSED_CONTRACTS.map((c) => [c.id, c]));

const RARE_PLUS_RARITIES: ReadonlySet<ContractRarity> = new Set([
  'rare',
  'very_rare',
  'legendary',
]);

const RARITY_COUNTS = CURSED_CONTRACTS.reduce<Record<ContractRarity, number>>(
  (acc, c) => {
    acc[c.rarity] += 1;
    return acc;
  },
  { common: 0, uncommon: 0, rare: 0, very_rare: 0, legendary: 0 },
);

function getContractWeight(contract: CursedContract): number {
  const tier = CONTRACT_RARITIES[contract.rarity];
  const count = Math.max(1, RARITY_COUNTS[contract.rarity]);
  return tier.weight / count;
}

function pickWeightedIndex(pool: readonly CursedContract[], rng: () => number): number {
  let totalWeight = 0;
  for (const c of pool) {
    totalWeight += getContractWeight(c);
  }
  let roll = Math.max(0, Math.min(0.999999, rng())) * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    roll -= getContractWeight(pool[i]);
    if (roll <= 0) return i;
  }
  return pool.length - 1;
}

export function getContractById(id: string): CursedContract | null {
  return CONTRACT_MAP.get(id) ?? null;
}

export function isContractUnlocked(
  contract: CursedContract,
  unlockedIds?: readonly string[],
): boolean {
  if (contract.unlockedByDefault) return true;
  return Boolean(unlockedIds && unlockedIds.includes(contract.id));
}

export function getUnlockedContracts(unlockedIds?: readonly string[]): CursedContract[] {
  return CURSED_CONTRACTS.filter((c) => isContractUnlocked(c, unlockedIds));
}

export function drawTwoUniqueContracts(
  options?: DrawContractsOptions,
): [CursedContract, CursedContract] {
  const rng = options?.rng ?? Math.random;
  const unlocked = getUnlockedContracts(options?.unlockedIds);
  const pool = unlocked.length >= 2 ? unlocked : [...CURSED_CONTRACTS];

  if (options?.guaranteeRarePlus) {
    const rarePlusPool = pool.filter((c) => RARE_PLUS_RARITIES.has(c.rarity));
    if (rarePlusPool.length > 0) {
      const guaranteedIdx = pickWeightedIndex(rarePlusPool, rng);
      const first = rarePlusPool[guaranteedIdx];
      const remainingPool = pool.filter((c) => c.id !== first.id);
      const secondIdx = pickWeightedIndex(remainingPool, rng);
      const second = remainingPool[secondIdx];
      return [first, second];
    }
  }

  const firstIdx = pickWeightedIndex(pool, rng);
  const [first] = pool.splice(firstIdx, 1);
  const secondIdx = pickWeightedIndex(pool, rng);
  const [second] = pool.splice(secondIdx, 1);
  return [first, second];
}
