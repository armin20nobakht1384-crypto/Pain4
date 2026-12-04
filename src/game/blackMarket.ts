import { Config } from './config';
import type { GridNav } from './nav';
import { isPointInForest, pickBestTransitionGate } from './worldGeometry';
import type {
  AudioPort,
  BlackMarketMutateOption,
  BlackMarketRivalTarget,
  BlackMarketToolInfo,
  BloodBaitOrb,
  BloodBaitState,
  Building,
  BuildingKind,
  DrawerActionItem,
  DrawerViewModel,
  EventFeedTone,
  GameCommand,
  MimicCrate,
  Monster,
  MutationToast,
  MutationTrait,
  Room,
  Shockwave,
  SlashArc,
  Survivor,
  Vec2,
  WoodsEmerald,
} from './types';

export interface MutationTraitMeta {
  id: MutationTrait;
  icon: string;
  name: string;
  color: string;
  bg: string;
  desc: string;
}

export const MUTATION_TRAITS: Record<MutationTrait, MutationTraitMeta> = {
  inferno: {
    id: 'inferno',
    icon: '🔥',
    name: 'INFERNO',
    color: '#fb923c',
    bg: '#431407',
    desc: 'Ignites Monster: 10 dmg/s burn for 4s',
  },
  cryo: {
    id: 'cryo',
    icon: '❄️',
    name: 'CRYO-CORE',
    color: '#38bdf8',
    bg: '#082f49',
    desc: 'Shots slow Monster -30% for 2s',
  },
  volt: {
    id: 'volt',
    icon: '⚡',
    name: 'VOLT-ARC',
    color: '#facc15',
    bg: '#422006',
    desc: 'Every 4th hit: +45 dmg & 0.35s stun',
  },
  siphon: {
    id: 'siphon',
    icon: '💰',
    name: 'SIPHON',
    color: '#4ade80',
    bg: '#052e16',
    desc: 'Hits steal +$3; Printer/Drone +45%',
  },
  exec: {
    id: 'exec',
    icon: '💀',
    name: 'EXECUTIONER',
    color: '#fb7185',
    bg: '#4c0519',
    desc: '25% chance for 2.2x crit + slash VFX',
  },
};

export const ALL_MUTATION_TRAITS: readonly MutationTrait[] = [
  'inferno',
  'cryo',
  'volt',
  'siphon',
  'exec',
];

export interface BlackMarketHooks {
  audio: AudioPort;
  addPlayerCashStat: (amount: number) => void;
  spawnParticles: (x: number, y: number, col: string, n: number, spd: number) => void;
  spawnFloat: (x: number, y: number, txt: string, col: string) => void;
  addShockwave: (sw: Shockwave) => void;
  addSlashArc?: (arc: SlashArc) => void;
  addShake: (amount: number) => void;
  onEventFeed: ((text: string, tone: EventFeedTone) => void) | null;
  setMutationToast?: (toast: MutationToast) => void;
  getBuildingName?: (kind: BuildingKind, lv: number) => string;
  rooms: readonly Room[];
  survivors: readonly Survivor[];
  bloodBaitOrbs: BloodBaitOrb[];
  bloodBait: BloodBaitState;
  sabotageUnlocked?: boolean;
  mimicCrates?: MimicCrate[];
  nextMimicCrateId?: () => number;
}

export interface MutationHitHooks {
  applyDamageToMonster: (
    amount: number,
    fromPlayer: boolean,
    opts?: { knockbackX?: number; knockbackY?: number; particleCol?: string },
  ) => number;
  addPlayerCashStat: (amount: number) => void;
  spawnParticles: (x: number, y: number, col: string, n: number, spd: number) => void;
  spawnFloat: (x: number, y: number, txt: string, col: string) => void;
  addShockwave: (sw: Shockwave) => void;
  addSlashArc: (arc: SlashArc) => void;
}

/**
 * Curated deep-forest clearings spanning ALL 3 wings of the Cursed Forest
 * (North Whispering Canopy, West Bramble Hollow, East Sunken Glade),
 * spaced cleanly away from trees, gates, and shrines.
 */
const DEEP_WOODS_EMERALD_SPOTS: ReadonlyArray<Vec2> = [
  // North Wing (Whispering Canopy)
  { x: 215, y: -330 },
  { x: 505, y: -330 },
  { x: 360, y: -445 },
  // West Wing (Bramble Hollow)
  { x: -375, y: 245 },
  { x: -365, y: 615 },
  { x: -345, y: 1055 },
  // East Wing (Sunken Glade)
  { x: 1085, y: 245 },
  { x: 1075, y: 615 },
  { x: 1055, y: 1055 },
];

export function createEmptyBloodBaitState(): BloodBaitState {
  return {
    roomId: null,
    timer: 0,
    duration: Config.BLOOD_BAIT_DURATION,
    targetName: '',
  };
}

export function getBloodBaitCost(uses: number): number {
  return Config.BLOOD_BAIT_BASE_COST + Math.max(0, uses) * Config.BLOOD_BAIT_COST_STEP;
}

export const POWER_CUT_BASE_COST = 75;
export const POWER_CUT_COST_STEP = 25;
export const POWER_CUT_CD = 20;
export const POWER_CUT_DURATION = 6;
export const MIMIC_CRATE_COST = 1;
export const MIMIC_CRATE_CD = 35;

const MIMIC_CORRIDOR_SPOTS: ReadonlyArray<Vec2> = [
  { x: Config.CENTER_X, y: 460 },
  { x: Config.CENTER_X, y: 820 },
  { x: Config.CENTER_X, y: 260 },
  { x: 200, y: 640 },
  { x: 520, y: 640 },
];

export function getPowerCutCost(uses: number): number {
  return POWER_CUT_BASE_COST + Math.max(0, uses) * POWER_CUT_COST_STEP;
}

export function getSiphonOutputMultiplier(building: Building | null | undefined): number {
  if (!building || building.mutation !== 'siphon') return 1;
  return 1 + Config.MUTATION_SIPHON_OUTPUT_BOOST;
}

/**
 * Picks a random MutationTrait guaranteed to differ from `current` (if any).
 */
export function rollRandomMutationTrait(
  current: MutationTrait | null | undefined,
  rng: () => number = Math.random,
): MutationTrait {
  const candidates = current
    ? ALL_MUTATION_TRAITS.filter((t) => t !== current)
    : [...ALL_MUTATION_TRAITS];
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? candidates[0];
}

/**
 * Returns the dedicated non-overlapping corner coordinates for each of the 6 rooms'
 * Ruined Black Market (clear of Bed, Door, and all 6 floor build slots).
 */
export function getRoomBlackMarketPos(roomId: number): Vec2 {
  const T = Config.TILE;
  switch (roomId) {
    case 0: // North-Left (rows 1..8)
      return { x: (4.35 + 0.5) * T, y: (1.9 + 0.5) * T };
    case 1: // North-Right (rows 1..8)
      return { x: (12.65 + 0.5) * T, y: (1.9 + 0.5) * T };
    case 2: // Mid-Left (rows 10..17)
      return { x: (4.35 + 0.5) * T, y: (10.9 + 0.5) * T };
    case 3: // Mid-Right (rows 10..17)
      return { x: (12.65 + 0.5) * T, y: (10.9 + 0.5) * T };
    case 4: // South-Left (rows 23..30)
      return { x: (4.35 + 0.5) * T, y: (28.9 + 0.5) * T };
    case 5: // South-Right (rows 23..30)
    default:
      return { x: (12.65 + 0.5) * T, y: (28.9 + 0.5) * T };
  }
}

/**
 * Spawns 3–4 glowing Cursed Emeralds distributed across North, West, and East Cursed Forest wings.
 */
export function spawnCursedEmeralds(
  nextId: () => number,
  rng: () => number = Math.random,
): WoodsEmerald[] {
  const north = DEEP_WOODS_EMERALD_SPOTS.slice(0, 3);
  const west = DEEP_WOODS_EMERALD_SPOTS.slice(3, 6);
  const east = DEEP_WOODS_EMERALD_SPOTS.slice(6, 9);

  // Guarantee at least 1 Emerald in each of the 3 forest wings, plus an optional 4th bonus emerald
  const picked: Vec2[] = [
    north[Math.floor(rng() * north.length)],
    west[Math.floor(rng() * west.length)],
    east[Math.floor(rng() * east.length)],
  ];
  if (Config.WOODS_EMERALD_MAX_COUNT > 3 && rng() < 0.65) {
    const remaining = DEEP_WOODS_EMERALD_SPOTS.filter((s) => !picked.includes(s));
    if (remaining.length > 0) {
      picked.push(remaining[Math.floor(rng() * remaining.length)]);
    }
  }

  return picked.map((spot, idx) => ({
    id: nextId(),
    x: spot.x,
    y: spot.y,
    collected: false,
    collectAnim: 0,
    pulseSeed: idx * 1.93 + 0.4,
  }));
}

/**
 * Updates Emerald collection animations and grants +1 Emerald when an alive survivor walks over one.
 */
export function updateCursedEmeralds(
  emeralds: WoodsEmerald[],
  survivors: readonly Survivor[],
  dt: number,
  hooks: Pick<BlackMarketHooks, 'audio' | 'spawnParticles' | 'spawnFloat' | 'onEventFeed'>,
): void {
  for (let i = 0; i < emeralds.length; i++) {
    const em = emeralds[i];
    if (em.collected) {
      if (em.collectAnim > 0) {
        em.collectAnim = Math.max(0, em.collectAnim - dt * 3.0);
      }
      continue;
    }

    for (let si = 0; si < survivors.length; si++) {
      const s = survivors[si];
      if (!s.alive) continue;
      if (Math.hypot(s.x - em.x, s.y - em.y) <= 32) {
        em.collected = true;
        em.collectAnim = 1.0;
        s.emeralds += 1;
        if (s.isPlayer) {
          hooks.audio.play('cash');
          hooks.onEventFeed?.('Collected a Cursed Emerald (+1 💎)!', 'info');
        }
        hooks.spawnParticles(em.x, em.y - 8, '#34d399', 14, 115);
        hooks.spawnParticles(em.x, em.y - 10, '#a7f3d0', 7, 85);
        hooks.spawnFloat(em.x, em.y - 26, '+1 💎', '#34d399');
        break;
      }
    }
  }
}

/**
 * Builds the room drawer view model for either the Ruined Black Market ($120 repair)
 * or the repaired Black Market Terminal (Sell Emeralds, Blood Bait Orb, Mutate Structure).
 */
export function getBlackMarketDrawerViewModel(
  room: Room,
  survivor: Survivor,
  rooms: readonly Room[],
  survivors: readonly Survivor[],
  bloodBait: BloodBaitState,
  getBuildingName: (kind: BuildingKind, lv: number) => string,
  opts?: { sabotageUnlocked?: boolean; mimicCrates?: readonly MimicCrate[] },
): DrawerViewModel {
  if (!room.blackMarketRepaired) {
    const repairCost = Config.BLACK_MARKET_REPAIR_COST;
    const items: DrawerActionItem[] = [
      {
        id: 'repair-black-market',
        title: 'REPAIR BLACK MARKET',
        subtitle: 'Restore occult terminal to trade Emeralds & sabotage rivals',
        costLabel: `$${repairCost}`,
        enabled: survivor.cash >= repairCost,
        command: { type: 'repairBlackMarket' },
        icon: 'market',
        tone: 'emerald',
      },
    ];

    return {
      title: 'Ruined Black Market',
      badge: `RUIN $${repairCost}`,
      layout: 'actions',
      items,
    };
  }

  const rivals: BlackMarketRivalTarget[] = [];
  for (let ri = 0; ri < rooms.length; ri++) {
    const rm = rooms[ri];
    if (rm.id === room.id || rm.ownerId === null) continue;
    let owner: Survivor | null = null;
    for (let si = 0; si < survivors.length; si++) {
      const sv = survivors[si];
      if (sv.id === rm.ownerId && sv.alive) {
        owner = sv;
        break;
      }
    }
    if (!owner) continue;
    rivals.push({
      roomId: rm.id,
      ownerName: owner.name,
      doorLv: rm.doorLv + 1,
      doorBroken: rm.doorBroken,
      isBaited: bloodBait.roomId === rm.id && bloodBait.timer > 0,
      powerCutT: rm.powerCutT > 0 ? Math.ceil(rm.powerCutT) : 0,
    });
  }

  const structures: BlackMarketMutateOption[] = [];
  for (let i = 0; i < room.slots.length; i++) {
    const b = room.slots[i]?.building;
    if (!b) continue;
    structures.push({
      slotIdx: i,
      kind: b.kind,
      name: getBuildingName(b.kind, b.lv),
      lv: b.lv + 1,
      mutation: b.mutation ?? null,
    });
  }

  const sellCash = Config.EMERALD_SELL_CASH;
  const baitCost = getBloodBaitCost(survivor.bloodBaitUses);
  const baitCd = Math.max(0, Math.ceil(survivor.bloodBaitCd));
  const sabotageUnlocked = Boolean(opts?.sabotageUnlocked);
  const powerCutCost = getPowerCutCost(survivor.powerCutUses);
  const powerCutCd = Math.max(0, Math.ceil(survivor.powerCutCd));
  const mimicCrateCd = Math.max(0, Math.ceil(survivor.mimicCrateCd));
  let mimicCrateActive = false;
  if (opts?.mimicCrates) {
    for (let i = 0; i < opts.mimicCrates.length; i++) {
      if (opts.mimicCrates[i].ownerId === survivor.id) {
        mimicCrateActive = true;
        break;
      }
    }
  }
  let anyPowerCutActive = false;
  for (let i = 0; i < rivals.length; i++) {
    if ((rivals[i].powerCutT ?? 0) > 0) {
      anyPowerCutActive = true;
      break;
    }
  }

  const tools: BlackMarketToolInfo[] = [
    {
      id: 'blood_bait',
      name: 'Blood Bait Orb',
      unlocked: true,
      costLabel: `$${baitCost}`,
      cd: baitCd,
      active: bloodBait.timer > 0,
    },
    {
      id: 'power_cut',
      name: 'Power Cut',
      unlocked: sabotageUnlocked,
      costLabel: `$${powerCutCost}`,
      cd: powerCutCd,
      active: anyPowerCutActive,
    },
    {
      id: 'mimic_crate',
      name: 'Mimic Crate',
      unlocked: sabotageUnlocked,
      costLabel: `${MIMIC_CRATE_COST} 💎`,
      cd: mimicCrateCd,
      active: mimicCrateActive,
    },
  ];

  return {
    title: 'Black Market Terminal',
    badge: `💎 ${survivor.emeralds}`,
    layout: 'blackMarket',
    items: [
      {
        id: 'sell-emerald',
        title: 'Sell 1 Emerald',
        subtitle: `Exchange 1 💎 for +$${sellCash} Cash`,
        costLabel: `+$${sellCash}`,
        enabled: survivor.emeralds >= 1,
        command: { type: 'blackMarketTrade', action: 'sellEmerald' },
        icon: 'emerald',
        tone: 'emerald',
      },
    ],
    blackMarket: {
      emeralds: survivor.emeralds,
      cash: Math.floor(survivor.cash),
      sellCash,
      baitCost,
      baitCd,
      baitActiveRoomId: bloodBait.timer > 0 ? bloodBait.roomId : null,
      baitActiveTimer: Math.max(0, Math.ceil(bloodBait.timer)),
      sabotageUnlocked,
      powerCutCost,
      powerCutCd,
      powerCutDur: POWER_CUT_DURATION,
      mimicCrateCost: MIMIC_CRATE_COST,
      mimicCrateCd,
      mimicCrateActive,
      tools,
      rivals,
      structures,
    },
  };
}

/**
 * Validates and launches a Blood Bait Orb from the caster's room to a specific alive rival room.
 * Cost starts at $110 (+$40 per subsequent use) with a 25s cooldown.
 * Returns true if the orb was launched, false otherwise.
 */
export function launchBloodBaitOrb(
  survivor: Survivor,
  room: Room | null,
  targetRoomId: number,
  hooks: Pick<
    BlackMarketHooks,
    'audio' | 'spawnParticles' | 'spawnFloat' | 'rooms' | 'survivors' | 'bloodBaitOrbs'
  >,
): boolean {
  if (!room || !room.blackMarketRepaired) return false;
  if (survivor.bloodBaitCd > 0) return false;
  const targetRoom = hooks.rooms[targetRoomId];
  if (!targetRoom || targetRoom.id === room.id || targetRoom.ownerId === null) return false;
  const owner = hooks.survivors.find((s) => s.id === targetRoom.ownerId && s.alive);
  if (!owner) return false;

  const cost = getBloodBaitCost(survivor.bloodBaitUses);
  if (survivor.cash < cost) return false;

  survivor.cash -= cost;
  survivor.bloodBaitUses += 1;
  survivor.bloodBaitCd = Config.BLOOD_BAIT_CD;

  const sx = room.blackMarketPos.x;
  const sy = room.blackMarketPos.y - 18;
  const tx = targetRoom.x + targetRoom.w * 0.5;
  const ty = targetRoom.y + targetRoom.h * 0.48;

  hooks.bloodBaitOrbs.push({
    sx,
    sy,
    tx,
    ty,
    x: sx,
    y: sy,
    t: 0,
    duration: Config.BLOOD_BAIT_ORB_FLIGHT,
    targetRoomId: targetRoom.id,
    targetName: owner.name,
    casterId: survivor.id,
  });

  if (survivor.isPlayer) {
    hooks.audio.play('click');
  }
  hooks.spawnParticles(sx, sy, '#e11d48', 12, 110);
  hooks.spawnFloat(sx, sy - 14, 'BLOOD BAIT!', '#fb7185');
  return true;
}

export function executePowerCut(
  survivor: Survivor,
  room: Room | null,
  targetRoomId: number,
  hooks: Pick<
    BlackMarketHooks,
    | 'audio'
    | 'spawnParticles'
    | 'spawnFloat'
    | 'addShockwave'
    | 'onEventFeed'
    | 'rooms'
    | 'survivors'
    | 'sabotageUnlocked'
  >,
): boolean {
  if (!hooks.sabotageUnlocked || !room || !room.blackMarketRepaired) return false;
  if (survivor.powerCutCd > 0) return false;
  const targetRoom = hooks.rooms[targetRoomId];
  if (!targetRoom || targetRoom.id === room.id || targetRoom.ownerId === null) return false;

  let owner: Survivor | null = null;
  for (let i = 0; i < hooks.survivors.length; i++) {
    const sv = hooks.survivors[i];
    if (sv.id === targetRoom.ownerId && sv.alive) {
      owner = sv;
      break;
    }
  }
  if (!owner) return false;

  const cost = getPowerCutCost(survivor.powerCutUses);
  if (survivor.cash < cost) return false;

  survivor.cash -= cost;
  survivor.powerCutUses += 1;
  survivor.powerCutCd = POWER_CUT_CD;
  targetRoom.powerCutT = POWER_CUT_DURATION;

  const cx = targetRoom.x + targetRoom.w * 0.5;
  const cy = targetRoom.y + targetRoom.h * 0.5;
  if (survivor.isPlayer || owner.isPlayer) {
    hooks.audio.play('click');
  }
  hooks.spawnParticles(cx, cy, '#38bdf8', 14, 110);
  hooks.addShockwave({
    x: cx,
    y: cy,
    r: 12,
    maxR: 96,
    col: '#38bdf8',
    a: 0.9,
  });
  hooks.spawnFloat(cx, cy - 20, `POWER CUT ${POWER_CUT_DURATION}s!`, '#38bdf8');
  hooks.onEventFeed?.(
    `${survivor.name} triggered POWER CUT on ${owner.name}'s room (${POWER_CUT_DURATION}s)!`,
    'warn',
  );
  return true;
}

export function deployMimicCrate(
  survivor: Survivor,
  room: Room | null,
  x: number | undefined,
  y: number | undefined,
  hooks: Pick<
    BlackMarketHooks,
    | 'audio'
    | 'spawnParticles'
    | 'spawnFloat'
    | 'onEventFeed'
    | 'sabotageUnlocked'
    | 'mimicCrates'
    | 'nextMimicCrateId'
  >,
): boolean {
  if (!hooks.sabotageUnlocked || !room || !room.blackMarketRepaired) return false;
  if (!hooks.mimicCrates || !hooks.nextMimicCrateId) return false;
  if (survivor.mimicCrateCd > 0 || survivor.emeralds < MIMIC_CRATE_COST) return false;

  for (let i = 0; i < hooks.mimicCrates.length; i++) {
    if (hooks.mimicCrates[i].ownerId === survivor.id) {
      return false;
    }
  }

  let px = x;
  let py = y;
  if (px === undefined || py === undefined) {
    let chosen = MIMIC_CORRIDOR_SPOTS[0];
    for (let si = 0; si < MIMIC_CORRIDOR_SPOTS.length; si++) {
      const spot = MIMIC_CORRIDOR_SPOTS[si];
      let occupied = false;
      for (let ci = 0; ci < hooks.mimicCrates.length; ci++) {
        if (Math.hypot(hooks.mimicCrates[ci].x - spot.x, hooks.mimicCrates[ci].y - spot.y) < 40) {
          occupied = true;
          break;
        }
      }
      if (!occupied) {
        chosen = spot;
        break;
      }
    }
    px = chosen.x;
    py = chosen.y;
  }

  survivor.emeralds -= MIMIC_CRATE_COST;
  survivor.mimicCrateCd = MIMIC_CRATE_CD;
  hooks.mimicCrates.push({
    id: hooks.nextMimicCrateId(),
    ownerId: survivor.id,
    x: px,
    y: py,
  });

  if (survivor.isPlayer) {
    hooks.audio.play('build');
  }
  hooks.spawnParticles(px, py, '#f59e0b', 10, 85);
  hooks.spawnFloat(px, py - 22, 'MIMIC CRATE SET!', '#fbbf24');
  hooks.onEventFeed?.(`${survivor.name} planted a Mimic Crate in the corridor!`, 'warn');
  return true;
}

/**
 * Executes Black Market commands (repair, sell emerald, throw Blood Bait Orb, sabotage tools).
 * Returns true if the command was handled.
 */
export function executeBlackMarketCommand(
  cmd: GameCommand,
  survivor: Survivor,
  room: Room | null,
  hooks: BlackMarketHooks,
): boolean {
  if (cmd.type === 'repairBlackMarket') {
    if (!room || room.blackMarketRepaired) return true;
    const cost = Config.BLACK_MARKET_REPAIR_COST;
    if (survivor.cash < cost) return true;

    survivor.cash -= cost;
    room.blackMarketRepaired = true;
    if (survivor.isPlayer) {
      hooks.audio.play('build');
      hooks.onEventFeed?.('Black Market Terminal repaired!', 'info');
    }
    hooks.spawnParticles(room.blackMarketPos.x, room.blackMarketPos.y - 6, '#34d399', 16, 115);
    hooks.spawnParticles(room.blackMarketPos.x, room.blackMarketPos.y - 10, '#a7f3d0', 8, 80);
    hooks.spawnFloat(room.blackMarketPos.x, room.blackMarketPos.y - 24, 'MARKET REPAIRED!', '#34d399');
    return true;
  }

  if (cmd.type === 'blackMarketTrade' && cmd.action === 'sellEmerald') {
    if (!room || !room.blackMarketRepaired) return true;
    if (survivor.emeralds < 1) return true;

    const payout = Config.EMERALD_SELL_CASH;
    survivor.emeralds -= 1;
    survivor.cash += payout;
    if (survivor.isPlayer) {
      hooks.addPlayerCashStat(payout);
      hooks.audio.play('cash');
      hooks.onEventFeed?.(`Sold 1 💎 Emerald for +$${payout} Cash!`, 'info');
    }
    hooks.spawnParticles(room.blackMarketPos.x, room.blackMarketPos.y - 8, '#4ade80', 12, 95);
    hooks.spawnParticles(room.blackMarketPos.x, room.blackMarketPos.y - 8, '#fde047', 6, 85);
    hooks.spawnFloat(room.blackMarketPos.x, room.blackMarketPos.y - 24, `+$${payout} CASH`, '#4ade80');
    return true;
  }

  if (cmd.type === 'throwBloodBait') {
    launchBloodBaitOrb(survivor, room, cmd.targetRoomId, hooks);
    return true;
  }

  if (cmd.type === 'sabotagePowerCut') {
    executePowerCut(survivor, room, cmd.targetRoomId, hooks);
    return true;
  }

  if (cmd.type === 'sabotageMimicCrate') {
    deployMimicCrate(survivor, room, cmd.x, cmd.y, hooks);
    return true;
  }

  return false;
}

/**
 * Updates arcing Blood Bait Orbs in flight and ticks active Blood Bait duration.
 * On orb impact: splashes target room, activates 16s bait, and triggers immediate Monster roar.
 */
export function updateBloodBaitSystem(
  dt: number,
  orbs: BloodBaitOrb[],
  bloodBait: BloodBaitState,
  monster: Monster | null,
  rooms: readonly Room[],
  survivors: readonly Survivor[],
  hooks: Pick<
    BlackMarketHooks,
    'audio' | 'spawnParticles' | 'spawnFloat' | 'addShockwave' | 'addShake' | 'onEventFeed'
  >,
): boolean {
  let activatedImpact = false;

  // 1. Flight of arcing crimson Blood Bait Orbs
  for (let i = orbs.length - 1; i >= 0; i--) {
    const orb = orbs[i];
    orb.t += dt;
    const u = Math.min(1, orb.t / Math.max(0.05, orb.duration));
    orb.x = orb.sx + (orb.tx - orb.sx) * u;
    orb.y = orb.sy + (orb.ty - orb.sy) * u;

    if (Math.random() < 0.65) {
      const arcZ = Math.sin(u * Math.PI) * 95;
      hooks.spawnParticles(orb.x, orb.y - arcZ, '#f43f5e', 1, 38);
    }

    if (u >= 1) {
      orbs.splice(i, 1);
      const rm = rooms[orb.targetRoomId];
      const ownerAlive = Boolean(
        rm && rm.ownerId !== null && survivors.some((s) => s.id === rm.ownerId && s.alive),
      );
      hooks.spawnParticles(orb.tx, orb.ty, '#e11d48', 18, 130);
      hooks.spawnParticles(orb.tx, orb.ty, '#fda4af', 8, 90);
      hooks.addShockwave({
        x: orb.tx,
        y: orb.ty,
        r: 12,
        maxR: 110,
        col: '#e11d48',
        a: 0.95,
      });
      hooks.spawnFloat(orb.tx, orb.ty - 20, 'BLOOD BAIT!', '#fb7185');
      hooks.addShake(6.5);

      if (ownerAlive) {
        bloodBait.roomId = orb.targetRoomId;
        bloodBait.timer = Config.BLOOD_BAIT_DURATION;
        bloodBait.duration = Config.BLOOD_BAIT_DURATION;
        bloodBait.targetName = orb.targetName;
        activatedImpact = true;

        hooks.onEventFeed?.(`BLOOD BAIT THROWN AT ${orb.targetName}'s ROOM!`, 'danger');

        // Monster immediately roars and drops current target
        if (monster && monster.hp > 0) {
          monster.roarT = Math.max(monster.roarT, 0.65);
          hooks.audio.play('roar', 0.95);
          hooks.addShockwave({
            x: monster.x,
            y: monster.y,
            r: 14,
            maxR: 140,
            col: '#e11d48',
            a: 0.92,
          });
          hooks.spawnFloat(monster.x, monster.y - 38, 'BAITED!', '#fb7185');
        }
      }
    }
  }

  // 2. Active Blood Bait timer & validity check
  if (bloodBait.timer > 0 && bloodBait.roomId !== null) {
    bloodBait.timer = Math.max(0, bloodBait.timer - dt);
    const rm = rooms[bloodBait.roomId];
    const ownerAlive = Boolean(
      rm && rm.ownerId !== null && survivors.some((s) => s.id === rm.ownerId && s.alive),
    );
    if (bloodBait.timer <= 0 || !ownerAlive) {
      bloodBait.roomId = null;
      bloodBait.timer = 0;
      bloodBait.targetName = '';
    }
  }

  return activatedImpact;
}

export interface BaitNavCache {
  path: Vec2[];
  repathT: number;
  roomId: number | null;
}

/**
 * Relentlessly overrides AI Monster steering toward ONLY the Blood-Baited rival room during NIGHT
 * (yields whenever an exposed survivor is in the open via m.hunterChaseActive).
 * Zero modifications to bots.ts required.
 */
export function steerMonsterToBaitedRoom(
  dt: number,
  m: Monster,
  rooms: readonly Room[],
  survivors: readonly Survivor[],
  bloodBait: BloodBaitState,
  nav: GridNav,
  cache: BaitNavCache,
): boolean {
  if (m.isPlayer || m.hunterChaseActive) return false;
  if (bloodBait.roomId === null || bloodBait.timer <= 0) {
    cache.path = [];
    cache.roomId = null;
    return false;
  }

  const rm = rooms[bloodBait.roomId];
  if (!rm || rm.ownerId === null) return false;
  const owner = survivors.find((s) => s.id === rm.ownerId && s.alive);
  if (!owner) return false;

  const tx = rm.doorBroken ? owner.x : rm.door.outX;
  const ty = rm.doorBroken ? owner.y : rm.door.outY;

  // If Monster is currently out in any wing of the 3-sided Cursed Forest, cross back through the nearest gate
  if (isPointInForest(m.x, m.y)) {
    cache.path = [];
    const gate = pickBestTransitionGate(m.x, m.y, tx, ty);
    const gdx = gate.insideX - m.x;
    const gdy = gate.insideY - m.y;
    const gd = Math.max(0.001, Math.hypot(gdx, gdy));
    m.vx = gdx / gd;
    m.vy = gdy / gd;
    if (Math.abs(m.vx) > 0.1) m.facing = m.vx > 0 ? 1 : -1;
    return true;
  }

  const distTarget = Math.hypot(tx - m.x, ty - m.y);
  if (!rm.doorBroken && distTarget <= 18) {
    m.vx = 0;
    m.vy = 0;
    m.facing = rm.door.x >= m.x ? 1 : -1;
    if (m.skills.frenzy.cd <= 0 && m.skills.frenzy.act <= 0) {
      m.skills.frenzy.cd = Config.SKILLS.frenzy.cd;
      m.skills.frenzy.act = Config.SKILLS.frenzy.dur;
    }
    return true;
  }

  cache.repathT -= dt;
  if (cache.roomId !== rm.id || cache.path.length === 0 || cache.repathT <= 0) {
    cache.roomId = rm.id;
    cache.repathT = 0.4;
    cache.path = nav.findPath(m.x, m.y, tx, ty, rooms, m, true);
  }

  while (cache.path.length > 0 && Math.hypot(cache.path[0].x - m.x, cache.path[0].y - m.y) < 14) {
    cache.path.shift();
  }

  if (cache.path.length > 0) {
    const wp = cache.path[0];
    const dx = wp.x - m.x;
    const dy = wp.y - m.y;
    const d = Math.max(0.001, Math.hypot(dx, dy));
    m.vx = dx / d;
    m.vy = dy / d;
    if (Math.abs(m.vx) > 0.1) m.facing = m.vx > 0 ? 1 : -1;
    return true;
  }

  if (distTarget > 4) {
    m.vx = (tx - m.x) / distTarget;
    m.vy = (ty - m.y) / distTarget;
    if (Math.abs(m.vx) > 0.1) m.facing = m.vx > 0 ? 1 : -1;
  } else {
    m.vx = 0;
    m.vy = 0;
  }
  return true;
}

/**
 * Applies Structure Mutation on-hit combat effects when a mutated Turret or Frost Coil damages the Monster.
 * Returns the final primary hit damage (adjusted for Executioner 2.2x crits).
 */
export function applyMutationOnMonsterHit(
  mutation: MutationTrait | null | undefined,
  baseDamage: number,
  monster: Monster,
  owner: Survivor | null,
  building: Building | null,
  hooks: MutationHitHooks,
  rng: () => number = Math.random,
): number {
  if (!mutation || monster.hp <= 0) return baseDamage;

  let finalDmg = baseDamage;
  const fromPlayer = Boolean(owner?.isPlayer);

  switch (mutation) {
    case 'inferno': {
      monster.burnT = Math.max(monster.burnT, Config.MUTATION_INFERNO_DUR);
      monster.burnDps = Config.MUTATION_INFERNO_DPS;
      monster.burnFromPlayer = monster.burnFromPlayer || fromPlayer;
      hooks.spawnParticles(monster.x, monster.y - 14, '#fb923c', 4, 85);
      break;
    }
    case 'cryo': {
      monster.slowPct = Math.max(monster.slowPct, Config.MUTATION_CRYO_SLOW);
      monster.slowT = Math.max(monster.slowT, Config.MUTATION_CRYO_DUR);
      hooks.spawnParticles(monster.x, monster.y - 14, '#7dd3fc', 4, 72);
      break;
    }
    case 'volt': {
      if (building) {
        building.voltHits = (building.voltHits ?? 0) + 1;
        if (building.voltHits % Config.MUTATION_VOLT_EVERY === 0) {
          hooks.applyDamageToMonster(Config.MUTATION_VOLT_DMG, fromPlayer, {
            particleCol: '#facc15',
          });
          monster.stunT = Math.max(monster.stunT, Config.MUTATION_VOLT_STUN);
          monster.voltFxT = 0.28;
          hooks.addShockwave({
            x: monster.x,
            y: monster.y - 12,
            r: 8,
            maxR: 46,
            col: '#facc15',
            a: 0.9,
          });
          hooks.spawnParticles(monster.x, monster.y - 14, '#fef08a', 9, 115);
          hooks.spawnFloat(monster.x, monster.y - 34, `⚡ +${Config.MUTATION_VOLT_DMG}`, '#fde047');
        }
      }
      break;
    }
    case 'siphon': {
      if (owner && owner.alive) {
        const stolen = Config.MUTATION_SIPHON_CASH;
        owner.cash += stolen;
        if (owner.isPlayer) {
          hooks.addPlayerCashStat(stolen);
          hooks.spawnFloat(monster.x + (rng() - 0.5) * 14, monster.y - 28, `+$${stolen}`, '#4ade80');
        }
        hooks.spawnParticles(monster.x, monster.y - 12, '#4ade80', 3, 72);
      }
      break;
    }
    case 'exec': {
      if (rng() < Config.MUTATION_EXEC_CHANCE) {
        finalDmg = baseDamage * Config.MUTATION_EXEC_MULT;
        hooks.addSlashArc({
          x: monster.x,
          y: monster.y - 14,
          ang: (rng() - 0.5) * 1.8,
          life: 0.24,
          maxLife: 0.24,
        });
        hooks.spawnParticles(monster.x, monster.y - 14, '#f43f5e', 9, 118);
        hooks.spawnFloat(monster.x, monster.y - 36, `💀 CRIT -${Math.round(finalDmg)}`, '#fb7185');
      }
      break;
    }
  }

  return finalDmg;
}

/**
 * Ticks Inferno burning DoT and orange embers on the Monster.
 */
export function updateMonsterMutationEffects(
  dt: number,
  monster: Monster,
  hooks: Pick<MutationHitHooks, 'applyDamageToMonster' | 'spawnParticles'>,
): void {
  if (monster.voltFxT > 0) {
    monster.voltFxT = Math.max(0, monster.voltFxT - dt);
  }
  if (monster.stunT > 0) {
    monster.stunT = Math.max(0, monster.stunT - dt);
  }
  if (monster.burnT > 0) {
    monster.burnT = Math.max(0, monster.burnT - dt);
    hooks.applyDamageToMonster(monster.burnDps * dt, monster.burnFromPlayer);
    monster.burnFxT -= dt;
    if (monster.burnFxT <= 0) {
      monster.burnFxT = 0.14;
      hooks.spawnParticles(
        monster.x + (Math.random() - 0.5) * 16,
        monster.y - 14 + (Math.random() - 0.5) * 12,
        Math.random() < 0.5 ? '#fb923c' : '#f97316',
        2,
        48,
      );
    }
    if (monster.burnT <= 0) {
      monster.burnFromPlayer = false;
    }
  }
}
