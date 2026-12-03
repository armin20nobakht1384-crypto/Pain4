export type MonsterSkillTier = 'base' | 'common' | 'rare' | 'legendary';

export type MonsterSkillType = 'active' | 'passive';

export type MonsterSkillParamValue = number | boolean;

export interface MonsterSkillDefinition {
  id: string;
  name: string;
  tier: MonsterSkillTier;
  type: MonsterSkillType;
  cooldownSec: number;
  crystalCost: 0 | 1 | 2 | 4;
  slotCost: 0 | 1;
  description: string;
  params: Readonly<Record<string, MonsterSkillParamValue>>;
  /** Optional future sprite/icon asset path hook */
  iconPath?: string;
  /** Optional future codex/draft card art asset path hook */
  cardArtPath?: string;
  /** Optional future VFX key hook for canvas/particle playback */
  vfxKey?: string;
}

export const MONSTER_SKILLS = {
  // Base Skills (0 slots, always available to Monster)
  shadow_dash: {
    id: 'shadow_dash',
    name: 'Shadow Dash',
    tier: 'base',
    type: 'active',
    cooldownSec: 9,
    crystalCost: 0,
    slotCost: 0,
    description: 'Surge forward in a dark burst to close distance on fleeing survivors.',
    params: {
      dashDistancePx: 145,
      burstSpeedMult: 2.4,
      durationSec: 0.28,
    },
    vfxKey: 'monster_shadow_dash',
  },
  blood_frenzy: {
    id: 'blood_frenzy',
    name: 'Blood Frenzy',
    tier: 'base',
    type: 'active',
    cooldownSec: 14,
    crystalCost: 0,
    slotCost: 0,
    description: 'Unleash a ferocious rampage, gaining +45% attack speed for 4s.',
    params: {
      attackSpeedBonusPct: 45,
      durationSec: 4,
    },
    vfxKey: 'monster_blood_frenzy',
  },

  // Common Skills (1 Crystal, 1 Slot)
  thick_hide: {
    id: 'thick_hide',
    name: 'Thick Hide',
    tier: 'common',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 1,
    slotCost: 1,
    description: 'Hardens corrupted flesh for +20% maximum HP.',
    params: {
      maxHpBonusPct: 20,
    },
    vfxKey: 'monster_thick_hide',
  },
  razor_claws: {
    id: 'razor_claws',
    name: 'Razor Claws',
    tier: 'common',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 1,
    slotCost: 1,
    description: 'Serrated talons shred barricades for +15% door damage.',
    params: {
      doorDmgBonusPct: 15,
    },
    vfxKey: 'monster_razor_claws',
  },
  forest_stalker: {
    id: 'forest_stalker',
    name: 'Forest Stalker',
    tier: 'common',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 1,
    slotCost: 1,
    description: 'Move +15% faster outdoors across the Cursed Woods.',
    params: {
      outdoorSpeedBonusPct: 15,
    },
    vfxKey: 'monster_forest_stalker',
  },
  infernal_feast: {
    id: 'infernal_feast',
    name: 'Infernal Feast',
    tier: 'common',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 1,
    slotCost: 1,
    description: 'Take -50% damage from demons and gain +15% Crystal drop chance.',
    params: {
      demonDamageTakenReductionPct: 50,
      crystalDropChanceBonusPct: 15,
    },
    vfxKey: 'monster_infernal_feast',
  },

  // Rare Skills (2 Crystals, 1 Slot)
  stone_skin: {
    id: 'stone_skin',
    name: 'Stone Skin',
    tier: 'rare',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 2,
    slotCost: 1,
    description: 'Immune to knockback and take -20% damage from survivor firearms.',
    params: {
      knockbackImmune: true,
      gunDamageReductionPct: 20,
    },
    vfxKey: 'monster_stone_skin',
  },
  vampiric_claws: {
    id: 'vampiric_claws',
    name: 'Vampiric Claws',
    tier: 'rare',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 2,
    slotCost: 1,
    description: 'Drain 15% of melee damage dealt back as health.',
    params: {
      lifestealPct: 15,
    },
    vfxKey: 'monster_vampiric_claws',
  },
  crushing_blow: {
    id: 'crushing_blow',
    name: 'Crushing Blow',
    tier: 'rare',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 2,
    slotCost: 1,
    description: '25% chance on door strikes to land a 2.5x critical smash.',
    params: {
      doorCritChancePct: 25,
      doorCritMultiplier: 2.5,
    },
    vfxKey: 'monster_crushing_blow',
  },
  cursed_aura: {
    id: 'cursed_aura',
    name: 'Cursed Aura',
    tier: 'rare',
    type: 'passive',
    cooldownSec: 0,
    crystalCost: 2,
    slotCost: 1,
    description: 'Dread presence slows nearby survivor door repairs by 50%.',
    params: {
      repairSpeedReductionPct: 50,
      auraRadiusPx: 220,
    },
    vfxKey: 'monster_cursed_aura',
  },
  king_of_night: {
    id: 'king_of_night',
    name: 'King of Night',
    tier: 'rare',
    type: 'active',
    cooldownSec: 24,
    crystalCost: 2,
    slotCost: 1,
    description: 'Plunges the entire map into heavy darkness for all survivors for 6s.',
    params: {
      durationSec: 6,
      mapWideDarkness: true,
    },
    vfxKey: 'monster_king_of_night',
  },

  // Legendary Skills (4 Crystals, 1 Slot)
  hellfire_emp: {
    id: 'hellfire_emp',
    name: 'Hellfire EMP',
    tier: 'legendary',
    type: 'active',
    cooldownSec: 25,
    crystalCost: 4,
    slotCost: 1,
    description: 'Disables nearby turrets for 4s and blasts the nearest door for 20% max HP.',
    params: {
      turretDisableSec: 4,
      nearestDoorMaxHpDmgPct: 20,
      radiusPx: 240,
    },
    vfxKey: 'monster_hellfire_emp',
  },
  summon_demons: {
    id: 'summon_demons',
    name: 'Summon Demons',
    tier: 'legendary',
    type: 'active',
    cooldownSec: 30,
    crystalCost: 4,
    slotCost: 1,
    description: 'Spawns 2 allied demons for 12s to tank turret fire and assault doors.',
    params: {
      summonCount: 2,
      durationSec: 12,
      tanksTurrets: true,
      attacksDoors: true,
    },
    vfxKey: 'monster_summon_demons',
  },
} as const satisfies Record<string, MonsterSkillDefinition>;

export type MonsterSkillId = keyof typeof MONSTER_SKILLS;

export const MONSTER_SKILL_TIERS_ORDERED: readonly MonsterSkillTier[] = [
  'base',
  'common',
  'rare',
  'legendary',
] as const;

export const MONSTER_CODEX_TIERS: readonly Exclude<MonsterSkillTier, 'base'>[] = [
  'common',
  'rare',
  'legendary',
] as const;

export const MONSTER_SKILL_LIST: readonly MonsterSkillDefinition[] = Object.values(MONSTER_SKILLS);

export function getMonsterSkillById(id: string): MonsterSkillDefinition | undefined {
  return (MONSTER_SKILLS as Record<string, MonsterSkillDefinition | undefined>)[id];
}

export function getMonsterSkillsByTier(tier: MonsterSkillTier): MonsterSkillDefinition[] {
  return MONSTER_SKILL_LIST.filter((skill) => skill.tier === tier);
}
