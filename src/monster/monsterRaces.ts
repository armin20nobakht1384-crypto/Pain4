/**
 * Monster Race Registry & Mana System Definitions.
 * Extensible data-driven registry with optional spritePath/iconPath hooks for future art assets.
 */

export type MonsterRaceId = 'blood_weaver' | 'blood_lycan' | 'doppelganger';

export type MonsterRaceAbilityId =
  // Blood Weaver
  | 'invisible_web'
  | 'parasite_cocoon'
  | 'mimic_crate'
  // Blood Lycan
  | 'hunter_leap'
  | 'eclipse_howl'
  | 'feral_fury'
  // The Doppelganger
  | 'false_skin'
  | 'emerald_bait'
  | 'decoy_shadow';

export const DEFAULT_MONSTER_RACE_ID: MonsterRaceId = 'blood_lycan';

/** Default unlock levels for Ability 1, Ability 2, and Ability 3 (configurable per ability). */
export const DEFAULT_RACE_ABILITY_UNLOCK_LEVELS: readonly [1, 3, 6] = [1, 3, 6] as const;

export const MANA_CONFIG = {
  maxMana: 100,
  passiveRegenPerSec: 3,
  onDoorHit: 4,
  onSurvivorHit: 15,
  onDemonKill: 25,
} as const;

export interface MonsterRaceAbilityDefinition {
  readonly id: MonsterRaceAbilityId;
  readonly raceId: MonsterRaceId;
  readonly slotIndex: 0 | 1 | 2;
  readonly name: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly manaCost: number;
  readonly cooldownSec: number;
  /** Monster Menu Level required to unlock this ability (Slot 0 = Lv 1; Slots 1 & 2 default to Lv 3 & Lv 6). */
  readonly unlockLevel: number;
  readonly accentColor: string;
  /** Optional future custom icon asset path hook. */
  readonly iconPath?: string;
  /** Optional future custom sprite/VFX asset path hook. */
  readonly spritePath?: string;
  readonly params: Readonly<Record<string, number | boolean>>;
}

export interface MonsterRaceDefinition {
  readonly id: MonsterRaceId;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly glowColor: string;
  /** Optional future race character sprite sheet path hook. */
  readonly spritePath?: string;
  /** Optional future race emblem/icon path hook. */
  readonly iconPath?: string;
  readonly abilities: readonly [
    MonsterRaceAbilityDefinition,
    MonsterRaceAbilityDefinition,
    MonsterRaceAbilityDefinition,
  ];
}

export const MONSTER_RACES: Readonly<Record<MonsterRaceId, MonsterRaceDefinition>> = {
  blood_weaver: {
    id: 'blood_weaver',
    name: 'Blood Weaver',
    title: 'Crimson Arachnid',
    description:
      'Area-denial predator that ensnares survivors with faint webs, drains room wealth via cocoons, and plants cursed mimic crates.',
    primaryColor: '#7f1d1d',
    accentColor: '#e11d48',
    glowColor: 'rgba(225, 29, 72, 0.35)',
    abilities: [
      {
        id: 'invisible_web',
        raceId: 'blood_weaver',
        slotIndex: 0,
        name: 'Invisible Web',
        shortLabel: 'WEB',
        description:
          'Spin up to 3 faint web traps. Stepping in roots a survivor for 2.5s and pings their location.',
        manaCost: 30,
        cooldownSec: 10,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[0],
        accentColor: '#fda4af',
        params: {
          maxTraps: 3,
          rootDurationSec: 2.5,
          triggerRadiusPx: 26,
          pingDurationSec: 3.0,
        },
      },
      {
        id: 'parasite_cocoon',
        raceId: 'blood_weaver',
        slotIndex: 1,
        name: 'Parasite Cocoon',
        shortLabel: 'COCOON',
        description:
          'Latch an 18s wall cocoon (3 hits to break for $150 survivor bounty) that drains 35% of nearby room income into Mana & XP.',
        manaCost: 50,
        cooldownSec: 18,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[1],
        accentColor: '#fb7185',
        params: {
          durationSec: 18,
          hitsToBreak: 3,
          survivorBountyCash: 150,
          incomeDrainPct: 35,
          drainRadiusPx: 220,
          manaPerDrainedCash: 0.45,
          xpPerDrainedCash: 0.55,
        },
      },
      {
        id: 'mimic_crate',
        raceId: 'blood_weaver',
        slotIndex: 2,
        name: 'Cursed Mimic Crate',
        shortLabel: 'MIMIC',
        description:
          'Plant a fake cursed Silver Crate that explodes when shot into 3 mini-spiders slowing survivors for 4s.',
        manaCost: 75,
        cooldownSec: 28,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[2],
        accentColor: '#f43f5e',
        params: {
          maxCrates: 2,
          spiderCount: 3,
          spiderDurationSec: 8,
          spiderSpeed: 148,
          slowDurationSec: 4,
          slowPct: 35,
        },
      },
    ],
  },

  blood_lycan: {
    id: 'blood_lycan',
    name: 'Blood Lycan',
    title: 'Apex Stalker',
    description:
      'Relentless melee juggernaut built for high-speed pursuits, map-wide eclipse hunts, and unstoppable door sieges.',
    primaryColor: '#991b1b',
    accentColor: '#f97316',
    glowColor: 'rgba(249, 115, 22, 0.36)',
    abilities: [
      {
        id: 'hunter_leap',
        raceId: 'blood_lycan',
        slotIndex: 0,
        name: 'Hunter Leap',
        shortLabel: 'LEAP',
        description: 'Lunge forward in a rapid predator dash to close distance instantly.',
        manaCost: 25,
        cooldownSec: 8,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[0],
        accentColor: '#fb923c',
        params: {
          dashDistancePx: 165,
          burstDurationSec: 0.26,
          burstSpeedMult: 2.5,
        },
      },
      {
        id: 'eclipse_howl',
        raceId: 'blood_lycan',
        slotIndex: 1,
        name: 'Eclipse Howl',
        shortLabel: 'HOWL',
        description:
          'Unleash a 6s global darkness across all survivors while gaining +20% movement speed.',
        manaCost: 55,
        cooldownSec: 22,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[1],
        accentColor: '#c084fc',
        params: {
          durationSec: 6.0,
          speedBonusPct: 20,
        },
      },
      {
        id: 'feral_fury',
        raceId: 'blood_lycan',
        slotIndex: 2,
        name: 'Feral Fury',
        shortLabel: 'FURY',
        description:
          'Enter a 5s blood rage: +50% attack speed, knockback immunity, and melee door hits inflict a 4s bleed DoT.',
        manaCost: 70,
        cooldownSec: 25,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[2],
        accentColor: '#ef4444',
        params: {
          durationSec: 5.0,
          attackSpeedBonusPct: 50,
          knockbackImmune: true,
          doorBleedDurationSec: 4.0,
          doorBleedDpsPctOfHit: 30,
        },
      },
    ],
  },

  doppelganger: {
    id: 'doppelganger',
    name: 'The Doppelganger',
    title: 'Shifting Phantom',
    description:
      'Deceptive ambush specialist that wears survivor skins, lures greed with fake Emeralds, and sends shadow decoys against turrets.',
    primaryColor: '#581c87',
    accentColor: '#a855f7',
    glowColor: 'rgba(168, 85, 247, 0.36)',
    abilities: [
      {
        id: 'false_skin',
        raceId: 'doppelganger',
        slotIndex: 0,
        name: 'False Skin',
        shortLabel: 'SKIN',
        description:
          'Disguise as a living survivor for up to 12s until attacking or taking damage. First strike deals 1.8x damage.',
        manaCost: 35,
        cooldownSec: 14,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[0],
        accentColor: '#d8b4fe',
        params: {
          durationSec: 12.0,
          firstStrikeMult: 1.8,
        },
      },
      {
        id: 'emerald_bait',
        raceId: 'doppelganger',
        slotIndex: 1,
        name: 'Emerald Bait',
        shortLabel: 'BAIT',
        description:
          'Drop 2 fake glowing Emeralds. Touching explodes smoke, stuns for 2.5s, and opens a 3s instant-teleport window to the victim.',
        manaCost: 45,
        cooldownSec: 18,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[1],
        accentColor: '#34d399',
        params: {
          baitCount: 2,
          maxBaits: 4,
          triggerRadiusPx: 28,
          stunDurationSec: 2.5,
          teleportWindowSec: 3.0,
          smokeDurationSec: 3.0,
        },
      },
      {
        id: 'decoy_shadow',
        raceId: 'doppelganger',
        slotIndex: 2,
        name: 'Decoy Shadow',
        shortLabel: 'DECOY',
        description:
          'Project a 4s shadow illusion that assaults the nearest door and tanks turrets while you turn invisible.',
        manaCost: 75,
        cooldownSec: 30,
        unlockLevel: DEFAULT_RACE_ABILITY_UNLOCK_LEVELS[2],
        accentColor: '#818cf8',
        params: {
          durationSec: 4.0,
          decoyMaxHp: 260,
          decoySpeed: 138,
          decoyAtkCd: 0.9,
        },
      },
    ],
  },
} as const;

export const MONSTER_RACE_LIST: readonly MonsterRaceDefinition[] = [
  MONSTER_RACES.blood_lycan,
  MONSTER_RACES.blood_weaver,
  MONSTER_RACES.doppelganger,
] as const;

const RACE_ABILITY_MAP: Readonly<Record<MonsterRaceAbilityId, MonsterRaceAbilityDefinition>> = {
  invisible_web: MONSTER_RACES.blood_weaver.abilities[0],
  parasite_cocoon: MONSTER_RACES.blood_weaver.abilities[1],
  mimic_crate: MONSTER_RACES.blood_weaver.abilities[2],
  hunter_leap: MONSTER_RACES.blood_lycan.abilities[0],
  eclipse_howl: MONSTER_RACES.blood_lycan.abilities[1],
  feral_fury: MONSTER_RACES.blood_lycan.abilities[2],
  false_skin: MONSTER_RACES.doppelganger.abilities[0],
  emerald_bait: MONSTER_RACES.doppelganger.abilities[1],
  decoy_shadow: MONSTER_RACES.doppelganger.abilities[2],
};

export function isValidMonsterRaceId(value: unknown): value is MonsterRaceId {
  return (
    value === 'blood_weaver' ||
    value === 'blood_lycan' ||
    value === 'doppelganger'
  );
}

export function getMonsterRaceById(raceId: string): MonsterRaceDefinition {
  if (isValidMonsterRaceId(raceId)) {
    return MONSTER_RACES[raceId];
  }
  return MONSTER_RACES[DEFAULT_MONSTER_RACE_ID];
}

export function getRaceAbilityById(
  abilityId: MonsterRaceAbilityId,
): MonsterRaceAbilityDefinition {
  return RACE_ABILITY_MAP[abilityId];
}

export function getRaceAbilityBySlot(
  raceId: MonsterRaceId,
  abilityIndex: number,
): MonsterRaceAbilityDefinition | null {
  const race = MONSTER_RACES[raceId];
  if (!race) return null;
  if (abilityIndex < 0 || abilityIndex >= race.abilities.length) return null;
  return race.abilities[abilityIndex] ?? null;
}
