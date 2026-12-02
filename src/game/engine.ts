import {
  createEmptyBloodBaitState,
  executeBlackMarketCommand,
  getBlackMarketDrawerViewModel,
  getPowerCutCost,
  getRoomBlackMarketPos,
  launchBloodBaitOrb,
  spawnCursedEmeralds,
  steerMonsterToBaitedRoom,
  updateBloodBaitSystem,
  updateCursedEmeralds,
  type BaitNavCache,
} from './blackMarket';
import { Config } from './config';
import {
  drawTwoUniqueContracts,
  getContractById,
  type ContractModifiers,
} from './cursedContracts';
import { GridNav } from './nav';
import { accountStorageService } from '../services/accountStorage';
import type {
  AudioPort,
  BannerTone,
  BloodBaitOrb,
  BloodBaitState,
  BuildingKind,
  ContractOfferState,
  CrimsonFootprint,
  DrawerActionItem,
  DrawerTarget,
  DrawerViewModel,
  EventFeedTone,
  FloatingText,
  FloorStyle,
  GameCommand,
  GameMode,
  GamePhase,
  GreedFogPack,
  HudSnapshot,
  LootCrate,
  MatchEndResult,
  MatchStats,
  MimicCrate,
  Monster,
  MonsterEvoId,
  MonsterEvoOfferState,
  NightEventId,
  NightEventState,
  NightfallAlert,
  Particle,
  Projectile,
  Role,
  Room,
  RosterEntry,
  RuinLootPile,
  Shockwave,
  SirenBeaconHud,
  SlashArc,
  SupplyDropRewardType,
  SupplyDropState,
  Survivor,
  WoodlandZombie,
  WoodsEmerald,
  WoodsTree,
  WorldView,
} from './types';

const EMPTY_MIMICS: MimicCrate[] = [];
const EMPTY_FOOTPRINTS: CrimsonFootprint[] = [];
const EMPTY_GREED_PACKS: GreedFogPack[] = [];
const EMPTY_RUIN_LOOT: RuinLootPile[] = [];
const EMPTY_SIRENS: SirenBeaconHud[] = [];
const EMPTY_POWER_CUTS: Array<{ roomId: number; timer: number }> = [];
const EMPTY_EVO_IDS: MonsterEvoId[] = [];
const NIGHT_EVENT_POOL: readonly NightEventId[] = ['door_rust', 'greed_fog', 'blood_moon'];
const TIER1_EVOS: readonly MonsterEvoId[] = ['emp_roar', 'trap_stalker'];
const TIER2_EVOS: readonly MonsterEvoId[] = ['siege_breaker', 'phantom_step'];

const PARTICLE_POOL_SIZE = Config.MAX_PARTICLES;

/**
 * Pure spatial adjacency helper for each room's 2-column × 3-row floor slot grid:
 *   0 | 1
 *   2 | 3
 *   4 | 5
 * Returns orthogonally adjacent (up/down/left/right) slot indices.
 */
export function getOrthogonalSlotIndices(slotIdx: number): number[] {
  if (slotIdx < 0 || slotIdx >= 6) return [];
  const col = slotIdx % 2;
  const row = Math.floor(slotIdx / 2);
  const neighbors: number[] = [];
  if (col > 0) neighbors.push(slotIdx - 1);
  if (col < 1) neighbors.push(slotIdx + 1);
  if (row > 0) neighbors.push(slotIdx - 2);
  if (row < 2) neighbors.push(slotIdx + 2);
  return neighbors;
}

/**
 * Computes total Overclock boost fraction (e.g. 0.35 for +35%) granted to a slot
 * by all orthogonally adjacent Overclock Nodes. Overclock Nodes do not boost themselves.
 */
export function getSlotOverclockBonus(room: Room, slotIdx: number, includeEmpty = false): number {
  const sl = room.slots[slotIdx];
  if (!sl) return 0;
  if (!includeEmpty && (!sl.building || sl.building.kind === 'overclock')) return 0;
  let bonus = 0;
  for (const nIdx of getOrthogonalSlotIndices(slotIdx)) {
    const nb = room.slots[nIdx]?.building;
    if (nb && nb.kind === 'overclock') {
      bonus += Config.OVERCLOCK_NODES[nb.lv]?.boost ?? Config.OVERCLOCK_NODES[0].boost;
    }
  }
  return bonus;
}

export function getBuildingTable(kind: BuildingKind) {
  switch (kind) {
    case 'printer':
      return Config.PRINTERS;
    case 'turret':
      return Config.TURRETS;
    case 'frost':
      return Config.FROST_COILS;
    case 'drone':
      return Config.REPAIR_DRONES;
    case 'overclock':
      return Config.OVERCLOCK_NODES;
  }
}

export function getBuildingTotalCost(kind: BuildingKind, lv: number): number {
  const table = getBuildingTable(kind);
  let total = 0;
  for (let i = 0; i <= lv && i < table.length; i++) {
    total += table[i].cost;
  }
  return total;
}

export function getSellRefund(kind: BuildingKind, lv: number): number {
  return Math.round(getBuildingTotalCost(kind, lv) * Config.SELL_REFUND_RATIO);
}

/**
 * Pure 60fps Game Engine.
 * Zero React imports, zero DOM access, zero dependency on bots.ts.
 * All player, bot, or future network actions enter through `dispatch(actorId, cmd)`.
 */
export class GameEngine implements WorldView {
  readonly audio: AudioPort;
  readonly nav: GridNav;

  mode: GameMode = 'TITLE';
  playerRole: Role = 'survivor';
  phase: GamePhase = 'PREP';
  phaseTimer: number = Config.PREP_TIME;
  matchTimer: number = Config.TOTAL_TIME;
  dayCount = 1;
  nightCount = 0;
  time = 0;
  shake = 0;
  shakeDirX = 0;
  shakeDirY = 0;
  dangerIntensity = 0;
  doorThreatFlash = 0;
  nightfallAlert: NightfallAlert | null = null;
  hitstopTimer = 0;
  private dayWarnSent = false;
  private extractionWarnSent = false;
  private doorFeedCd: number[] = [0, 0, 0, 0];
  private nextWoodsEntityId = 1;
  selectedDrawerTarget: DrawerTarget | null = null;
  previewBuildKind: BuildingKind | null = null;

  rooms: Room[] = [];
  survivors: Survivor[] = [];
  monster: Monster | null = null;
  woodsTrees: WoodsTree[] = [];
  lootCrates: LootCrate[] = [];
  woodsEmeralds: WoodsEmerald[] = [];
  zombies: WoodlandZombie[] = [];
  supplyDrop: SupplyDropState | null = null;
  ruinLoot: RuinLootPile[] = [];
  mimicCrates: MimicCrate[] = [];
  crimsonFootprints: CrimsonFootprint[] = [];
  greedPacks: GreedFogPack[] = [];
  nightEvent: NightEventState | null = null;
  nightEventTelegraph: NightEventState | null = null;
  monsterEvoOffer: MonsterEvoOfferState = {
    tier: null,
    options: [],
    timer: 0,
    resolved: true,
  };
  private supplyDropSpawnedThisPhase = false;
  private nextRuinLootId = 1;
  private nextMimicCrateId = 1;
  private nextFootprintId = 1;
  private nextGreedPackId = 1;
  private defenderShakeT = 0;
  private lastNightEventId: NightEventId | null = null;
  private nightEventTriggeredThisNight = false;
  private aiSabotageCheckT = 0;
  projectiles: Projectile[] = [];
  bloodBaitOrbs: BloodBaitOrb[] = [];
  bloodBait: BloodBaitState = createEmptyBloodBaitState();
  private baitNavCache: BaitNavCache = { path: [], repathT: 0, roomId: null };
  readonly particlePool: Particle[];
  private particleCursor = 0;
  floats: FloatingText[] = [];
  shockwaves: Shockwave[] = [];
  slashArcs: SlashArc[] = [];
  stats: MatchStats & {
    cratesLooted: number;
    bloodBaitsUsed: number;
    doorsBreached: number;
    survivalSec: number;
    bountyActive: boolean;
  } = {
    cash: 0,
    dmg: 0,
    time: 0,
    kills: 0,
    cratesLooted: 0,
    bloodBaitsUsed: 0,
    doorsBreached: 0,
    survivalSec: 0,
    bountyActive: false,
  };
  private activeSurvivorPerk: string | null = null;
  private activeMonsterRelic: string | null = null;
  private bloodhoundTimer = 0;
  contractOffer: ContractOfferState = {
    options: [],
    timer: 0,
    activeId: null,
    resolved: true,
  };

  onBanner: ((text: string, tone: BannerTone) => void) | null = null;
  onEventFeed: ((text: string, tone: EventFeedTone) => void) | null = null;
  onEnd: ((result: MatchEndResult) => void) | null = null;

  constructor(audio: AudioPort, nav: GridNav) {
    this.audio = audio;
    this.nav = nav;
    this.particlePool = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      max: 1,
      col: '#ffffff',
      sz: 3,
    }));
    this.resetWorld();
  }

  static buildRoster(playerRole: Role): RosterEntry[] {
    const pool = [...Config.BOT_NAMES].sort(() => Math.random() - 0.5);
    const roster: RosterEntry[] = [];
    for (let i = 0; i < 4; i++) {
      const isPlayer = playerRole === 'survivor' && i === 0;
      roster.push({
        id: `s${i}`,
        role: 'survivor',
        isPlayer,
        name: isPlayer ? 'YOU' : pool.pop() ?? `Survivor_${i + 1}`,
      });
    }
    const monsterIsPlayer = playerRole === 'monster';
    roster.push({
      id: 'm0',
      role: 'monster',
      isPlayer: monsterIsPlayer,
      name: monsterIsPlayer ? 'YOU' : pool.pop() ?? 'Nightmare',
    });
    return roster;
  }

  resetWorld(): void {
    this.phase = 'PREP';
    this.phaseTimer = Config.PREP_TIME;
    this.matchTimer = Config.TOTAL_TIME;
    this.dayCount = 1;
    this.nightCount = 0;
    this.time = 0;
    this.shake = 0;
    this.shakeDirX = 0;
    this.shakeDirY = 0;
    this.dangerIntensity = 0;
    this.doorThreatFlash = 0;
    this.nightfallAlert = null;
    this.hitstopTimer = 0;
    this.dayWarnSent = false;
    this.extractionWarnSent = false;
    this.doorFeedCd = [0, 0, 0, 0];
    this.nextWoodsEntityId = 1;
    this.selectedDrawerTarget = null;
    this.previewBuildKind = null;

    this.rooms = this.createRooms();
    this.woodsTrees = this.createWoodsTrees();
    this.nav.setWoodsTrees(this.woodsTrees);
    this.lootCrates = [];
    this.woodsEmeralds = [];
    this.zombies = [];
    this.supplyDrop = null;
    this.ruinLoot = [];
    this.mimicCrates = [];
    this.crimsonFootprints = [];
    this.greedPacks = [];
    this.nightEvent = null;
    this.nightEventTelegraph = null;
    this.monsterEvoOffer = {
      tier: null,
      options: [],
      timer: 0,
      resolved: true,
    };
    this.supplyDropSpawnedThisPhase = false;
    this.nextRuinLootId = 1;
    this.nextMimicCrateId = 1;
    this.nextFootprintId = 1;
    this.nextGreedPackId = 1;
    this.defenderShakeT = 0;
    this.lastNightEventId = null;
    this.nightEventTriggeredThisNight = false;
    this.aiSabotageCheckT = 0;
    this.survivors = [];
    this.monster = null;
    this.projectiles = [];
    this.bloodBaitOrbs = [];
    this.bloodBait = createEmptyBloodBaitState();
    this.baitNavCache = { path: [], repathT: 0, roomId: null };
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].active = false;
    }
    this.particleCursor = 0;
    this.floats = [];
    this.shockwaves = [];
    this.slashArcs = [];
    this.stats = {
      cash: 0,
      dmg: 0,
      time: 0,
      kills: 0,
      cratesLooted: 0,
      bloodBaitsUsed: 0,
      doorsBreached: 0,
      survivalSec: 0,
      bountyActive: false,
    };
    this.activeSurvivorPerk = null;
    this.activeMonsterRelic = null;
    this.bloodhoundTimer = 0;
    this.contractOffer = {
      options: [],
      timer: 0,
      activeId: null,
      resolved: true,
    };
  }

  private createWoodsTrees(): WoodsTree[] {
    // Clean, atmospheric tree clusters leaving generous clearings for the Woods Gate (360, 0) & loot paths
    const layout: Array<[number, number, number, number, number]> = [
      // Outer west treeline
      [-28, -82, 16, 36, 0],
      [-36, -240, 17, 40, 1],
      [-22, -410, 16, 38, 2],
      // Outer east treeline
      [748, -82, 16, 36, 1],
      [756, -245, 17, 40, 2],
      [742, -415, 16, 38, 0],
      // North perimeter treeline
      [85, -512, 17, 40, 2],
      [245, -522, 16, 38, 0],
      [475, -522, 16, 38, 1],
      [635, -512, 17, 40, 2],
      // Interior forest groves (clean circular collision obstacles)
      [125, -130, 15, 34, 0],
      [235, -210, 15, 36, 1],
      [95, -325, 16, 38, 2],
      [595, -130, 15, 34, 1],
      [485, -210, 15, 36, 2],
      [625, -325, 16, 38, 0],
      [360, -295, 16, 38, 1],
      [360, -455, 15, 34, 0],
    ];
    return layout.map(([x, y, r, canopyR, variant], idx) => ({
      id: idx + 1,
      x,
      y,
      r,
      canopyR,
      variant,
    }));
  }

  /**
   * Spawns a fresh wave of 4-6 glowing Supply Crates and 5-8 weak Woodland Zombies (Crawlers)
   * across the Cursed Woods. Strictly caps active zombies at Config.WOODS_MAX_ZOMBIES (8).
   */
  spawnWoodsWave(): void {
    // 5 well-placed Supply Crates (3 standard near/mid-woods + 2 deeper rare stashes)
    const crateSpots: Array<{
      x: number;
      y: number;
      kind: 'cash' | 'gold_stash' | 'free_door';
      value: number;
    }> = [
      { x: 220, y: -110, kind: 'cash', value: 45 },
      { x: 505, y: -115, kind: 'cash', value: 55 },
      { x: 360, y: -195, kind: 'cash', value: 75 },
      { x: 135, y: -435, kind: 'gold_stash', value: 120 },
      { x: 585, y: -435, kind: 'free_door', value: 100 },
    ];

    this.lootCrates = crateSpots.map((sp, idx) => ({
      id: this.nextWoodsEntityId++,
      x: sp.x,
      y: sp.y,
      kind: sp.kind,
      value: sp.value,
      opened: false,
      openAnim: 0,
      pulseSeed: idx * 1.37,
    }));

    // Spawn 2–3 glowing Cursed Emeralds in the deeper northern half of Cursed Woods (y < -260)
    this.woodsEmeralds = spawnCursedEmeralds(() => this.nextWoodsEntityId++);

    // Keep surviving zombies & top up cleanly to 6-8 total (hard cap Config.WOODS_MAX_ZOMBIES = 8)
    this.zombies = this.zombies.filter((z) => z.alive);
    const guardSpots: Array<[number, number]> = [
      [180, -255],
      [540, -255],
      [270, -355],
      [450, -355],
      [145, -395],
      [575, -395],
      [355, -385],
    ];
    for (let i = 0; i < guardSpots.length && this.zombies.length < Config.WOODS_MAX_ZOMBIES; i++) {
      const [gx, gy] = guardSpots[i];
      const occupied = this.zombies.some((z) => Math.hypot(z.x - gx, z.y - gy) < 42);
      if (occupied) continue;
      this.zombies.push({
        id: this.nextWoodsEntityId++,
        x: gx,
        y: gy,
        radius: 12,
        hp: Config.WOODS_ZOMBIE_HP,
        maxHp: Config.WOODS_ZOMBIE_HP,
        speed: Config.WOODS_ZOMBIE_SPD,
        dmg: Config.WOODS_ZOMBIE_DMG,
        atkCd: 0,
        hitT: 0,
        facing: i % 2 === 0 ? 1 : -1,
        walkPhase: i * 1.1,
        homeX: gx,
        homeY: gy,
        alive: true,
      });
    }
  }

  private createRooms(): Room[] {
    const T = Config.TILE;
    const defs: Array<{
      id: number;
      side: 'left' | 'right';
      floor: FloorStyle;
      c1: number;
      r1: number;
      c2: number;
      r2: number;
      doorCol: number;
      doorRows: [number, number];
      attackTile: { c: number; r: number };
      bedTile: { c: number; r: number };
      slotTiles: Array<[number, number]>;
    }> = [
      {
        id: 0,
        side: 'left',
        floor: 'wood',
        c1: 1,
        r1: 1,
        c2: 5,
        r2: 12,
        doorCol: 6,
        doorRows: [8, 9],
        attackTile: { c: 7, r: 8.5 },
        bedTile: { c: 2, r: 4.3 },
        slotTiles: [
          [2, 6.5],
          [4, 6.5],
          [2, 8.6],
          [4, 8.6],
          [2, 10.7],
          [4, 10.7],
        ],
      },
      {
        id: 1,
        side: 'right',
        floor: 'checker',
        c1: 12,
        r1: 1,
        c2: 16,
        r2: 12,
        doorCol: 11,
        doorRows: [8, 9],
        attackTile: { c: 10, r: 8.5 },
        bedTile: { c: 15, r: 4.3 },
        slotTiles: [
          [13, 6.5],
          [15, 6.5],
          [13, 8.6],
          [15, 8.6],
          [13, 10.7],
          [15, 10.7],
        ],
      },
      {
        id: 2,
        side: 'left',
        floor: 'terra',
        c1: 1,
        r1: 19,
        c2: 5,
        r2: 30,
        doorCol: 6,
        doorRows: [22, 23],
        attackTile: { c: 7, r: 22.5 },
        bedTile: { c: 2, r: 26.8 },
        slotTiles: [
          [2, 20.6],
          [4, 20.6],
          [2, 22.6],
          [4, 22.6],
          [2, 24.6],
          [4, 24.6],
        ],
      },
      {
        id: 3,
        side: 'right',
        floor: 'rug',
        c1: 12,
        r1: 19,
        c2: 16,
        r2: 30,
        doorCol: 11,
        doorRows: [22, 23],
        attackTile: { c: 10, r: 22.5 },
        bedTile: { c: 15, r: 26.8 },
        slotTiles: [
          [13, 20.6],
          [15, 20.6],
          [13, 22.6],
          [15, 22.6],
          [13, 24.6],
          [15, 24.6],
        ],
      },
    ];

    return defs.map((d) => ({
      ...d,
      x: d.c1 * T,
      y: d.r1 * T,
      w: (d.c2 - d.c1 + 1) * T,
      h: (d.r2 - d.r1 + 1) * T,
      bed: { x: (d.bedTile.c + 0.5) * T, y: (d.bedTile.r + 0.5) * T },
      door: {
        x: (d.doorCol + 0.5) * T,
        y: (d.doorRows[0] + 1) * T,
        outX: (d.attackTile.c + 0.5) * T,
        outY: (d.attackTile.r + 0.5) * T,
      },
      ownerId: null,
      bedLv: 0,
      doorLv: 0,
      doorHp: Config.DOORS[0].hp,
      doorMaxHp: Config.DOORS[0].hp,
      doorBroken: false,
      doorFlash: 0,
      doorRecoil: 0,
      doorOpenAmt: 0,
      repairCd: 0,
      repairActiveT: 0,
      repairHealRemaining: 0,
      repairSparkT: 0,
      blackMarketRepaired: false,
      blackMarketPos: getRoomBlackMarketPos(d.id),
      powerCutT: 0,
      slots: d.slotTiles.map(([c, r]) => ({
        x: (c + 0.5) * T,
        y: (r + 0.5) * T,
        building: null,
      })),
    }));
  }

  startMatch(playerRole: Role, roster: RosterEntry[]): void {
    this.playerRole = playerRole;
    this.resetWorld();
    this.mode = 'PLAYING';

    const profile = accountStorageService.getProfile();
    this.activeSurvivorPerk =
      playerRole === 'survivor' ? profile.equippedSurvivorPerk : null;
    this.activeMonsterRelic =
      playerRole === 'monster' ? profile.equippedMonsterRelic : null;
    this.stats.bountyActive = profile.winStreak >= 3;

    if (playerRole === 'survivor') {
      const guaranteeRarePlus = profile.pendingBloodOffering === 'cursed_reroll_plus';
      if (guaranteeRarePlus) {
        accountStorageService.consumeBloodOffering();
      }
      const [c1, c2] = drawTwoUniqueContracts({
        unlockedIds: profile.unlockedContractIds,
        guaranteeRarePlus,
      });
      this.contractOffer = {
        options: [c1.id, c2.id],
        timer: 6.0,
        activeId: null,
        resolved: false,
      };
    } else {
      this.contractOffer = {
        options: [],
        timer: 0,
        activeId: null,
        resolved: true,
      };
    }

    const spawns = [
      { x: 320, y: 500 },
      { x: 400, y: 500 },
      { x: 320, y: 780 },
      { x: 400, y: 780 },
    ];
    const colors = ['#2dd4bf', '#38bdf8', '#a78bfa', '#fbbf24'];
    let si = 0;

    for (const p of roster) {
      if (p.role === 'survivor') {
        const sp = spawns[si % 4];
        this.survivors.push({
          id: p.id,
          name: p.name,
          isPlayer: p.isPlayer,
          color: colors[si % 4],
          x: sp.x,
          y: sp.y,
          radius: 13,
          vx: 0,
          vy: 0,
          speed: 172,
          hp: 100,
          maxHp: 100,
          alive: true,
          cash: Config.START_CASH,
          emeralds: 0,
          bloodBaitUses: 0,
          bloodBaitCd: 0,
          incAcc: 0,
          roomId: null,
          isSleeping: false,
          isHunting: false,
          state: 'IDLE',
          gunLv: 0,
          shootCd: 0,
          fireT: 0,
          hitT: 0,
          facing: 1,
          facingSmooth: 1,
          aimAngle: si % 2 === 0 ? Math.PI : 0,
          walkPhase: 0,
          speedNorm: 0,
          dustT: 0,
          incomePopAcc: 0,
          incomePopT: 0,
          path: [],
          claimRoomId: null,
          stepAudioT: 0,
          lastCheckX: sp.x,
          lastCheckY: sp.y,
          stuckTimer: 0,
          carriedLoot: 0,
          enteredWoodsThisPhase: false,
          closeCallClaimed: false,
          powerCutUses: 0,
          powerCutCd: 0,
          mimicCrateCd: 0,
          stunT: 0,
          sirenT: 0,
          trapStalkerTrailT: 0,
          trapStalkerTickT: 0,
        });
        si++;
      } else {
        const lv = Config.MONSTERS[0];
        this.monster = {
          id: p.id,
          name: p.name,
          isPlayer: p.isPlayer,
          x: Config.CENTER_X,
          y: Config.CENTER_Y,
          radius: 15,
          vx: 0,
          vy: 0,
          lv: 0,
          xp: 0,
          hp: lv.hp,
          maxHp: lv.hp,
          dmg: lv.dmg,
          speed: lv.spd,
          state: 'IDLE',
          atkCd: 0,
          atkAnimT: 0,
          roarT: 0,
          hitT: 0,
          facing: 1,
          facingSmooth: 1,
          lungeX: 0,
          lungeY: 0,
          walkPhase: 0,
          stepAudioT: 0,
          trailT: 0,
          slowT: 0,
          slowPct: 0,
          burnT: 0,
          burnDps: 0,
          burnFromPlayer: false,
          burnFxT: 0,
          stunT: 0,
          voltFxT: 0,
          hunterChaseActive: false,
          skills: {
            roar: { cd: 0, act: 0 },
            frenzy: { cd: 0, act: 0 },
            dash: { cd: 0, act: 0 },
          },
          afterimages: [],
          lastCheckX: Config.CENTER_X,
          lastCheckY: Config.CENTER_Y,
          stuckTimer: 0,
          evolutionStage: 0,
          scale: 1,
          blackoutT: 0,
          blackoutCd: 0,
          evolutions: [],
          siegeHitCount: 0,
          phantomStepT: 0,
          phantomStepCd: 0,
        };
      }
    }
    this.spawnWoodsWave();
    this.audio.setPaused(false);
    this.audio.setPhaseAtmosphere(this.phase, true);
  }

  pause(): void {
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.audio.setPaused(true);
    }
  }

  resume(): void {
    if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.audio.setPaused(false);
    }
  }

  /**
   * Computes normalized Monster proximity [0..1] to the human player (or their claimed room).
   * Used for dynamic NIGHT heartbeat tempo/volume, crimson danger vignette, and monster footstep volume.
   */
  getMonsterThreatProximity(): number {
    const m = this.monster;
    if (!m || m.hp <= 0) return 0;
    if (this.playerRole === 'monster') return 0;

    const pSurv = this.getPlayerSurvivor();
    if (!pSurv || !pSurv.alive) return 0;

    let minDist = Math.hypot(m.x - pSurv.x, m.y - pSurv.y);
    if (pSurv.roomId !== null) {
      const rm = this.rooms[pSurv.roomId];
      if (rm) {
        const doorDist = Math.hypot(m.x - rm.door.x, m.y - rm.door.y);
        if (doorDist < minDist) minDist = doorDist;
      }
    }

    const maxRange = 460;
    const closeRange = 55;
    if (minDist >= maxRange) return 0;
    if (minDist <= closeRange) return 1;
    return 1 - (minDist - closeRange) / (maxRange - closeRange);
  }

  getPlayer(): Survivor | Monster | null {
    if (this.playerRole === 'monster') return this.monster;
    return this.survivors.find((s) => s.isPlayer) ?? null;
  }

  getPlayerSurvivor(): Survivor | null {
    if (this.playerRole !== 'survivor') return null;
    return this.survivors.find((s) => s.isPlayer) ?? null;
  }

  private getPlayerContractModifiers(): ContractModifiers {
    const c = this.contractOffer.activeId ? getContractById(this.contractOffer.activeId) : null;
    return (
      c?.modifiers ?? {
        startCashBonus: 0,
        incomeMult: 1,
        moveSpeedMult: 1,
        doorHpMult: 1,
        damageMult: 1,
      }
    );
  }

  private claimRoomForSurvivor(s: Survivor, rm: Room): void {
    rm.ownerId = s.id;
    s.roomId = rm.id;
    if (s.isPlayer) {
      const mult = this.getPlayerContractModifiers().doorHpMult;
      if (mult !== 1) {
        const baseHp = Config.DOORS[rm.doorLv].hp;
        rm.doorMaxHp = Math.max(1, Math.round(baseHp * mult));
        rm.doorHp = rm.doorMaxHp;
      }
    }
  }

  getIncomeRate(s: Survivor): number {
    if (s.roomId === null) return 0;
    const r = this.rooms[s.roomId];
    let tot = s.isSleeping ? Config.BEDS[r.bedLv].inc : 0;
    if (r.powerCutT <= 0) {
      for (let i = 0; i < r.slots.length; i++) {
        const sl = r.slots[i];
        if (sl.building && sl.building.kind === 'printer') {
          const boost = 1 + getSlotOverclockBonus(r, i);
          tot += Config.PRINTERS[sl.building.lv].inc * boost;
        }
      }
    }
    if (s.isPlayer) {
      tot *= this.getPlayerContractModifiers().incomeMult;
    }
    if (this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0) {
      tot *= 2;
    }
    return Math.round(tot * 10) / 10;
  }

  private getBlackMarketHooks() {
    return {
      audio: this.audio,
      addPlayerCashStat: (amount: number) => {
        this.stats.cash += amount;
      },
      spawnParticles: (x: number, y: number, col: string, n: number, spd: number) =>
        this.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x: number, y: number, txt: string, col: string) =>
        this.spawnFloat(x, y, txt, col),
      addShockwave: (sw: Shockwave) => {
        this.shockwaves.push(sw);
      },
      addShake: (amount: number) => {
        this.shake = Math.max(this.shake, amount);
      },
      onEventFeed: this.onEventFeed,
      rooms: this.rooms,
      survivors: this.survivors,
      bloodBaitOrbs: this.bloodBaitOrbs,
      bloodBait: this.bloodBait,
      sabotageUnlocked: this.dayCount >= 2,
      mimicCrates: this.mimicCrates,
      nextMimicCrateId: () => this.nextMimicCrateId++,
    };
  }

  /**
   * Launches a Blood Bait Orb from the specified survivor's repaired Black Market (defaults to the human player)
   * toward an alive rival's room. Returns true if launched, false if unavailable/on cooldown/insufficient cash.
   */
  launchBloodBait(targetRoomId: number, actorId?: string): boolean {
    if (this.mode !== 'PLAYING') return false;
    const survivor = actorId
      ? this.survivors.find((s) => s.id === actorId && s.alive) ?? null
      : this.getPlayerSurvivor();
    if (!survivor || !survivor.alive || survivor.roomId === null) return false;
    const room = this.rooms[survivor.roomId] ?? null;
    const launched = launchBloodBaitOrb(
      survivor,
      room,
      targetRoomId,
      this.getBlackMarketHooks(),
    );
    if (launched && survivor.isPlayer) {
      this.stats.bloodBaitsUsed += 1;
    }
    return launched;
  }

  /**
   * Standardized Decoupled Command Bus (Bot & WebSocket-ready).
   */
  dispatch(actorId: string, cmd: GameCommand): void {
    if (this.mode !== 'PLAYING') return;
    if (this.monster && this.monster.id === actorId) {
      this.monsterCmd(cmd);
      return;
    }
    const s = this.survivors.find((x) => x.id === actorId);
    if (!s || !s.alive) return;
    this.survivorCmd(s, cmd);
  }

  handleSurvivorTap(wx: number, wy: number): { claimedRoom: boolean; drawerTarget: DrawerTarget | null } {
    const s = this.getPlayerSurvivor();
    if (!s || !s.alive) return { claimedRoom: false, drawerTarget: null };

    if (s.roomId === null) {
      for (const r of this.rooms) {
        if (r.ownerId === null && wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) {
          this.dispatch(s.id, { type: 'walkToRoom', roomId: r.id });
          this.audio.play('click');
          return { claimedRoom: true, drawerTarget: null };
        }
      }
      return { claimedRoom: false, drawerTarget: null };
    }

    const r = this.rooms[s.roomId];
    if (Math.hypot(wx - r.bed.x, wy - r.bed.y) <= 38) {
      return { claimedRoom: false, drawerTarget: { type: 'bed' } };
    }
    if (Math.hypot(wx - r.door.x, wy - r.door.y) <= 44) {
      return { claimedRoom: false, drawerTarget: { type: 'door' } };
    }
    if (Math.hypot(wx - r.blackMarketPos.x, wy - r.blackMarketPos.y) <= 32) {
      return { claimedRoom: false, drawerTarget: { type: 'blackMarket' } };
    }
    for (let i = 0; i < r.slots.length; i++) {
      if (Math.hypot(wx - r.slots[i].x, wy - r.slots[i].y) <= 30) {
        return { claimedRoom: false, drawerTarget: { type: 'slot', idx: i } };
      }
    }
    return { claimedRoom: false, drawerTarget: null };
  }

  getDrawerViewModel(target: DrawerTarget | null): DrawerViewModel | null {
    if (!target || this.playerRole !== 'survivor') return null;
    const s = this.getPlayerSurvivor();
    if (!s || !s.alive || s.roomId === null) return null;
    const r = this.rooms[s.roomId];
    const items: DrawerActionItem[] = [];

    if (target.type === 'bed') {
      const nb = Config.BEDS[r.bedLv + 1];
      if (nb) {
        items.push({
          id: 'upgrade-bed',
          title: 'Upgrade Bed',
          subtitle: `+$${nb.inc}/s sleeping`,
          costLabel: `$${nb.cost}`,
          enabled: s.cash >= nb.cost,
          command: { type: 'buyOrUpgrade', target: 'bed' },
        });
      } else {
        items.push({
          id: 'bed-max',
          title: 'MAX LEVEL',
          subtitle: 'Top income',
          costLabel: 'MAX',
          enabled: false,
          command: null,
        });
      }
      return { title: `Bed (Lv.${r.bedLv + 1})`, items };
    }

    if (target.type === 'door') {
      const nd = Config.DOORS[r.doorLv + 1];
      if (nd && !r.doorBroken) {
        const scaledDoorHp = Math.max(
          1,
          Math.round(nd.hp * this.getPlayerContractModifiers().doorHpMult),
        );
        items.push({
          id: 'upgrade-door',
          title: 'Upgrade Door',
          subtitle: `HP: ${scaledDoorHp}`,
          costLabel: `$${nd.cost}`,
          enabled: s.cash >= nd.cost,
          command: { type: 'buyOrUpgrade', target: 'door' },
        });
      }
      if (!r.doorBroken && r.doorHp < r.doorMaxHp) {
        const rc = Math.max(10, Math.ceil((r.doorMaxHp - r.doorHp) * 0.08));
        items.push({
          id: 'repair-door',
          title: 'Repair Door',
          subtitle: 'Restore 100% HP',
          costLabel: `$${rc}`,
          enabled: s.cash >= rc,
          command: { type: 'buyOrUpgrade', target: 'repair' },
        });
      }
      if (items.length === 0) {
        items.push({
          id: 'door-status',
          title: r.doorBroken ? 'BREACHED' : 'MAX LEVEL',
          subtitle: r.doorBroken ? 'Door destroyed' : 'Maximum armor',
          costLabel: r.doorBroken ? 'BROKEN' : 'MAX',
          enabled: false,
          command: null,
        });
      }
      return {
        title: `${Config.DOORS[r.doorLv].name} (${Math.ceil(r.doorHp)}/${r.doorMaxHp})`,
        items,
      };
    }

    if (target.type === 'blackMarket') {
      return getBlackMarketDrawerViewModel(
        r,
        s,
        this.rooms,
        this.survivors,
        this.bloodBait,
        (kind, lv) => getBuildingTable(kind)[lv]?.name ?? kind,
        { sabotageUnlocked: this.dayCount >= 2, mimicCrates: this.mimicCrates },
      );
    }

    const sl = r.slots[target.idx];
    if (!sl) return null;
    if (!sl.building) {
      const adjBoost = getSlotOverclockBonus(r, target.idx, true);
      items.push(
        {
          id: 'build-printer',
          title: 'Money Printer',
          subtitle: `+$${Config.PRINTERS[0].inc}/s passive cash`,
          costLabel: `$${Config.PRINTERS[0].cost}`,
          enabled: s.cash >= Config.PRINTERS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'printer' },
          icon: 'printer',
          previewKind: 'printer',
        },
        {
          id: 'build-turret',
          title: 'Auto Turret',
          subtitle: `${Config.TURRETS[0].dps} DPS auto-fire`,
          costLabel: `$${Config.TURRETS[0].cost}`,
          enabled: s.cash >= Config.TURRETS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'turret' },
          icon: 'turret',
          previewKind: 'turret',
        },
        {
          id: 'build-frost',
          title: 'Frost Coil',
          subtitle: `Slows Monster ${Math.round(Config.FROST_COILS[0].slow * 100)}%`,
          costLabel: `$${Config.FROST_COILS[0].cost}`,
          enabled: s.cash >= Config.FROST_COILS[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'frost' },
          icon: 'frost',
          previewKind: 'frost',
        },
        {
          id: 'build-drone',
          title: 'Repair Drone',
          subtitle: 'Auto-heals Door',
          costLabel: `$${Config.REPAIR_DRONES[0].cost}`,
          enabled: s.cash >= Config.REPAIR_DRONES[0].cost,
          command: { type: 'buyOrUpgrade', target: 'buildSlot', slotIdx: target.idx, kind: 'drone' },
          icon: 'drone',
          previewKind: 'drone',
        },
        {
          id: 'build-overclock',
          title: 'Overclock Node',
          subtitle: `+${Math.round(Config.OVERCLOCK_NODES[0].boost * 100)}% adjacent boost`,
          costLabel: `$${Config.OVERCLOCK_NODES[0].cost}`,
          enabled: s.cash >= Config.OVERCLOCK_NODES[0].cost,
          command: {
            type: 'buyOrUpgrade',
            target: 'buildSlot',
            slotIdx: target.idx,
            kind: 'overclock',
          },
          icon: 'overclock',
          previewKind: 'overclock',
        },
      );
      return {
        title: 'Build Structure',
        badge: adjBoost > 0 ? `⚡ +${Math.round(adjBoost * 100)}% BOOST` : undefined,
        layout: 'build5',
        items,
      };
    }

    const b = sl.building;
    const table = getBuildingTable(b.kind);
    const currentCfg = table[b.lv];
    const nextCfg = table[b.lv + 1];
    const boostPct = Math.round(getSlotOverclockBonus(r, target.idx) * 100);

    if (nextCfg) {
      let sub = '';
      if (b.kind === 'printer' && 'inc' in nextCfg) sub = `+$${nextCfg.inc}/s cash`;
      else if (b.kind === 'turret' && 'dps' in nextCfg) sub = `${nextCfg.dps} DPS • faster fire`;
      else if (b.kind === 'frost' && 'slow' in nextCfg)
        sub = `Slows ${Math.round(nextCfg.slow * 100)}% (${nextCfg.dur}s)`;
      else if (b.kind === 'drone' && 'hps' in nextCfg) sub = `Heals ${nextCfg.hps} HP/s`;
      else if (b.kind === 'overclock' && 'boost' in nextCfg)
        sub = `+${Math.round(nextCfg.boost * 100)}% adjacent boost`;

      items.push({
        id: 'upgrade-slot',
        title: `Upgrade Lv.${b.lv + 2}`,
        subtitle: sub,
        costLabel: `$${nextCfg.cost}`,
        enabled: s.cash >= nextCfg.cost,
        command: { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: target.idx },
        icon: 'upgrade',
      });
    } else {
      items.push({
        id: 'slot-max',
        title: 'MAX LEVEL',
        subtitle: 'Fully upgraded',
        costLabel: 'MAX',
        enabled: false,
        command: null,
      });
    }

    const refund = getSellRefund(b.kind, b.lv);
    items.push({
      id: 'sell-slot',
      title: 'Sell (70%)',
      subtitle: 'Clear slot & refund',
      costLabel: `+$${refund}`,
      enabled: true,
      command: { type: 'sellSlot', slotIdx: target.idx },
      icon: 'sell',
      tone: 'sell',
    });

    return {
      title: `${currentCfg.name} (Lv.${b.lv + 1})`,
      badge: boostPct > 0 ? `⚡ +${boostPct}% BOOST` : undefined,
      layout: 'actions',
      items,
    };
  }

  getHudSnapshot(activeDrawerTarget: DrawerTarget | null): HudSnapshot {
    const mn = this.monster;
    const pSurv = this.getPlayerSurvivor();
    const room = pSurv && pSurv.roomId !== null ? this.rooms[pSurv.roomId] : null;
    const nextDoor = room ? Config.DOORS[room.doorLv + 1] : Config.DOORS[1];
    const nextBed = room ? Config.BEDS[room.bedLv + 1] : Config.BEDS[1];
    const nextGun = pSurv ? Config.GUNS[pSurv.gunLv + 1] : undefined;

    const inWoods = Boolean(pSurv && pSurv.y < 0);
    const extractionPanic = Boolean(
      pSurv &&
        pSurv.alive &&
        (this.phase === 'PREP' || this.phase === 'DAY') &&
        this.phaseTimer <= Config.EXTRACTION_PANIC_SEC &&
        !this.inOwnRoom(pSurv) &&
        (inWoods || pSurv.roomId !== null),
    );
    const zombieInRange = Boolean(
      pSurv &&
        pSurv.alive &&
        pSurv.gunLv > 0 &&
        !this.inOwnRoom(pSurv) &&
        this.findNearestZombie(pSurv.x, pSurv.y, 235) !== null,
    );

    let aliveSurvivors = 0;
    let activeSirens: SirenBeaconHud[] = EMPTY_SIRENS;
    for (let i = 0; i < this.survivors.length; i++) {
      const sv = this.survivors[i];
      if (!sv.alive) continue;
      aliveSurvivors++;
      if (sv.sirenT > 0) {
        if (activeSirens === EMPTY_SIRENS) activeSirens = [];
        activeSirens.push({
          survivorId: sv.id,
          x: sv.x,
          y: sv.y,
          timer: Number(sv.sirenT.toFixed(1)),
        });
      }
    }

    const sabotageUnlocked = this.dayCount >= 2;
    let activePowerCuts: Array<{ roomId: number; timer: number }> = EMPTY_POWER_CUTS;
    for (let i = 0; i < this.rooms.length; i++) {
      const rm = this.rooms[i];
      if (rm.powerCutT > 0) {
        if (activePowerCuts === EMPTY_POWER_CUTS) activePowerCuts = [];
        activePowerCuts.push({ roomId: rm.id, timer: Math.ceil(rm.powerCutT) });
      }
    }

    let playerMimicActive = false;
    if (pSurv) {
      for (let i = 0; i < this.mimicCrates.length; i++) {
        if (this.mimicCrates[i].ownerId === pSurv.id) {
          playerMimicActive = true;
          break;
        }
      }
    }

    return {
      mode: this.mode,
      phase: this.phase,
      phaseTimer: Math.max(0, Math.ceil(this.phaseTimer)),
      matchTimer: Math.max(0, Math.ceil(this.matchTimer)),
      dayCount: this.dayCount,
      nightCount: this.nightCount,
      playerRole: this.playerRole,
      monsterLv: mn ? mn.lv + 1 : 1,
      monsterHp: mn ? Math.ceil(mn.hp) : 0,
      monsterMaxHp: mn ? mn.maxHp : Config.MONSTERS[0].hp,
      aliveSurvivors,
      totalSurvivors: this.survivors.length,
      survivor: pSurv
        ? {
            cash: Math.floor(pSurv.cash),
            emeralds: pSurv.emeralds,
            incomeRate: this.getIncomeRate(pSurv),
            roomId: pSurv.roomId,
            inOwnRoom: this.inOwnRoom(pSurv),
            doorLv: room ? room.doorLv + 1 : 1,
            doorCost: nextDoor ? nextDoor.cost : null,
            doorHp: room ? Math.ceil(room.doorHp) : Config.DOORS[0].hp,
            doorMaxHp: room ? room.doorMaxHp : Config.DOORS[0].hp,
            doorBroken: room ? room.doorBroken : false,
            repairCd: room ? Math.ceil(room.repairCd) : 0,
            repairActive: Boolean(room && room.repairActiveT > 0),
            bedLv: room ? room.bedLv + 1 : 1,
            bedCost: nextBed ? nextBed.cost : null,
            gunLv: pSurv.gunLv,
            gunCost: nextGun ? nextGun.cost : null,
            shotgunCd: Math.max(0, Number(pSurv.shootCd.toFixed(1))),
            monsterNearDoor: Boolean(
              room &&
                mn &&
                mn.hp > 0 &&
                this.phase === 'NIGHT' &&
                Math.hypot(mn.x - room.door.x, mn.y - room.door.y) <=
                  Config.SHOTGUN_DOOR_MANUAL_RANGE,
            ),
            isHunting: pSurv.isHunting,
            alive: pSurv.alive,
            inWoods,
            carriedLoot: pSurv.carriedLoot,
            zombieInRange,
            extractionPanic,
            extractionSeconds: Math.max(1, Math.ceil(this.phaseTimer)),
          }
        : null,
      monster:
        this.playerRole === 'monster' && mn
          ? {
              lv: mn.lv + 1,
              xp: Math.floor(mn.xp),
              nextXp: Config.MONSTERS[mn.lv].xp,
              isMaxLv: mn.lv >= 4,
              evolutionStage: mn.evolutionStage,
              evolutions: mn.evolutions.length > 0 ? [...mn.evolutions] : EMPTY_EVO_IDS,
              blackoutT: Math.max(0, Number(mn.blackoutT.toFixed(2))),
              blackoutCd: Math.max(0, Number(mn.blackoutCd.toFixed(2))),
              phantomStepT: Math.max(0, Number(mn.phantomStepT.toFixed(2))),
              phantomStepCd: Math.max(0, Number(mn.phantomStepCd.toFixed(2))),
              siegeHitCount: mn.siegeHitCount,
              skills: {
                roar: { cd: Math.ceil(mn.skills.roar.cd), act: mn.skills.roar.act },
                frenzy: { cd: Math.ceil(mn.skills.frenzy.cd), act: mn.skills.frenzy.act },
                dash: { cd: Math.ceil(mn.skills.dash.cd), act: mn.skills.dash.act },
              },
            }
          : null,
      drawer: this.getDrawerViewModel(activeDrawerTarget),
      mutationToast: null,
      contractOffer: {
        options: [...this.contractOffer.options],
        timer: this.contractOffer.timer,
        activeId: this.contractOffer.activeId,
        resolved: this.contractOffer.resolved,
      },
      supplyDrop: this.supplyDrop ? { ...this.supplyDrop } : null,
      ruinLoot: this.ruinLoot.length > 0 ? this.ruinLoot.map((p) => ({ ...p })) : EMPTY_RUIN_LOOT,
      blackoutT: mn ? Math.max(0, Number(mn.blackoutT.toFixed(2))) : 0,
      blackoutCd: mn ? Math.max(0, Number(mn.blackoutCd.toFixed(2))) : 0,
      sabotageUnlocked,
      sabotage: pSurv
        ? {
            unlocked: sabotageUnlocked,
            powerCutCost: getPowerCutCost(pSurv.powerCutUses),
            powerCutCd: Math.max(0, Math.ceil(pSurv.powerCutCd)),
            mimicCrateCd: Math.max(0, Math.ceil(pSurv.mimicCrateCd)),
            mimicCrateActive: playerMimicActive,
            activePowerCuts,
          }
        : null,
      survivorStunT: pSurv ? Math.max(0, Number(pSurv.stunT.toFixed(2))) : 0,
      survivorSirenT: pSurv ? Math.max(0, Number(pSurv.sirenT.toFixed(2))) : 0,
      mimicCrates:
        this.mimicCrates.length > 0 ? this.mimicCrates.map((c) => ({ ...c })) : EMPTY_MIMICS,
      activeSirens,
      crimsonFootprints:
        this.crimsonFootprints.length > 0
          ? this.crimsonFootprints.map((fp) => ({ ...fp }))
          : EMPTY_FOOTPRINTS,
      monsterEvoOffer: {
        tier: this.monsterEvoOffer.tier,
        options:
          this.monsterEvoOffer.options.length > 0
            ? [...this.monsterEvoOffer.options]
            : EMPTY_EVO_IDS,
        timer: this.monsterEvoOffer.timer,
        resolved: this.monsterEvoOffer.resolved,
      },
      monsterEvolutions:
        mn && mn.evolutions.length > 0 ? [...mn.evolutions] : EMPTY_EVO_IDS,
      defenderScreenShake: this.defenderShakeT > 0,
      nightEventTelegraph: this.nightEventTelegraph ? { ...this.nightEventTelegraph } : null,
      nightEvent: this.nightEvent ? { ...this.nightEvent } : null,
      greedPacks:
        this.greedPacks.length > 0 ? this.greedPacks.map((g) => ({ ...g })) : EMPTY_GREED_PACKS,
    };
  }

  private survivorCmd(s: Survivor, cmd: GameCommand): void {
    const r = s.roomId !== null ? this.rooms[s.roomId] : null;
    const orbsBefore = this.bloodBaitOrbs.length;
    if (executeBlackMarketCommand(cmd, s, r, this.getBlackMarketHooks())) {
      if (
        cmd.type === 'throwBloodBait' &&
        s.isPlayer &&
        this.bloodBaitOrbs.length > orbsBefore
      ) {
        this.stats.bloodBaitsUsed += 1;
      }
      return;
    }
    switch (cmd.type) {
      case 'moveVec': {
        if (s.stunT > 0) return;
        s.vx = cmd.dx;
        s.vy = cmd.dy;
        if (Math.hypot(cmd.dx, cmd.dy) > 0.1) {
          const wasSleeping = s.isSleeping;
          s.path = [];
          s.claimRoomId = null;
          s.isSleeping = false;
          if (Math.abs(cmd.dx) > 0.1) s.facing = cmd.dx > 0 ? 1 : -1;
          if (wasSleeping && s.isPlayer && !s.isHunting && s.roomId !== null) {
            this.spawnFloat(s.x, s.y - 30, 'LEFT BED', '#fbbf24');
            this.onEventFeed?.('LEFT BED — INCOME REDUCED', 'warn');
          }
        }
        break;
      }
      case 'walkToRoom': {
        if (s.stunT > 0) return;
        const tr = this.rooms[cmd.roomId];
        if (!tr) return;
        s.isSleeping = false;
        s.isHunting = false;
        s.claimRoomId = tr.id;
        s.path = this.nav.findPath(s.x, s.y, tr.bed.x, tr.bed.y, this.rooms, s, false);
        break;
      }
      case 'buyOrUpgrade':
        if (!r && cmd.target !== 'gun') return;
        if (cmd.target === 'bed' && r) {
          const nb = Config.BEDS[r.bedLv + 1];
          if (nb && s.cash >= nb.cost) {
            s.cash -= nb.cost;
            r.bedLv++;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(r.bed.x, r.bed.y - 24, `BED LV.${r.bedLv + 1}`, '#38bdf8');
          }
        } else if (cmd.target === 'door' && r) {
          const nd = Config.DOORS[r.doorLv + 1];
          if (nd && !r.doorBroken && s.cash >= nd.cost) {
            s.cash -= nd.cost;
            r.doorLv++;
            const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
            const scaledHp = Math.max(1, Math.round(nd.hp * mult));
            r.doorMaxHp = scaledHp;
            r.doorHp = scaledHp;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(r.door.x, r.door.y - 24, `DOOR LV.${r.doorLv + 1}`, '#7dd3fc');
          }
        } else if (cmd.target === 'repair' && r) {
          if (!r.doorBroken && r.doorHp < r.doorMaxHp) {
            const rc = Math.max(10, Math.ceil((r.doorMaxHp - r.doorHp) * 0.08));
            if (s.cash >= rc) {
              s.cash -= rc;
              r.doorHp = r.doorMaxHp;
              if (s.isPlayer) this.audio.play('build');
              this.spawnFloat(r.door.x, r.door.y - 24, 'REPAIRED!', '#4ade80');
            }
          }
        } else if (cmd.target === 'buildSlot' && r) {
          const sl = r.slots[cmd.slotIdx];
          if (sl && !sl.building) {
            const tb = getBuildingTable(cmd.kind);
            if (s.cash >= tb[0].cost) {
              s.cash -= tb[0].cost;
              sl.building = {
                kind: cmd.kind,
                lv: 0,
                cd: 0,
                stun: 0,
                angle: r.side === 'left' ? 0 : Math.PI,
                printT: 0,
                recoil: 0,
                buildAnim: 1.0,
                pulseAnim: 0,
                muzzleT: 0,
                beamT: 0,
                beamTx: 0,
                beamTy: 0,
              };
              if (s.isPlayer) this.audio.play('build');
              const buildMeta: Record<BuildingKind, { col: string; label: string }> = {
                printer: { col: '#4ade80', label: 'PRINTER' },
                turret: { col: '#38bdf8', label: 'TURRET' },
                frost: { col: '#7dd3fc', label: 'FROST COIL' },
                drone: { col: '#22d3ee', label: 'REPAIR DRONE' },
                overclock: { col: '#facc15', label: 'OVERCLOCK' },
              };
              const meta = buildMeta[cmd.kind];
              this.spawnParticles(sl.x, sl.y - 6, meta.col, 9, 78);
              this.spawnFloat(sl.x, sl.y - 18, meta.label, meta.col);
            }
          }
        } else if (cmd.target === 'upgradeSlot' && r) {
          const sl = r.slots[cmd.slotIdx];
          if (sl && sl.building) {
            const tb = getBuildingTable(sl.building.kind);
            const nx = tb[sl.building.lv + 1];
            if (nx && s.cash >= nx.cost) {
              s.cash -= nx.cost;
              sl.building.lv++;
              sl.building.buildAnim = 0.85;
              if (s.isPlayer) this.audio.play('build');
              this.spawnParticles(sl.x, sl.y - 6, '#facc15', 8, 80);
              this.spawnFloat(sl.x, sl.y - 18, `LV.${sl.building.lv + 1}`, '#facc15');
            }
          }
        } else if (cmd.target === 'gun') {
          const ng = Config.GUNS[s.gunLv + 1];
          if (ng && s.cash >= ng.cost) {
            s.cash -= ng.cost;
            s.gunLv++;
            if (s.isPlayer) this.audio.play('build');
            this.spawnFloat(s.x, s.y - 24, `SHOTGUN LV.${s.gunLv}`, '#fbbf24');
          }
        }
        break;
      case 'sellSlot': {
        if (!r) return;
        const sl = r.slots[cmd.slotIdx];
        if (!sl || !sl.building) return;
        const refund = getSellRefund(sl.building.kind, sl.building.lv);
        s.cash += refund;
        sl.building = null;
        if (s.isPlayer) this.audio.play('cash');
        this.spawnParticles(sl.x, sl.y - 6, '#facc15', 9, 75);
        this.spawnFloat(sl.x, sl.y - 18, `SOLD +$${refund}`, '#fde047');
        break;
      }
      case 'toggleHunt':
        if (s.stunT > 0) return;
        if (!r) return;
        // One-tap Return Home shortcut when currently out in the Cursed Woods
        if (s.y < 0 && !s.isHunting) {
          s.isSleeping = false;
          s.claimRoomId = r.id;
          s.path = this.nav.findPath(s.x, s.y, r.bed.x, r.bed.y, this.rooms, s, false);
          if (s.isPlayer) this.audio.play('click');
          break;
        }
        if (!s.isHunting) {
          if (this.phase !== 'DAY') return;
          if (s.gunLv === 0) {
            if (s.cash >= Config.GUNS[1].cost) {
              s.cash -= Config.GUNS[1].cost;
              s.gunLv = 1;
            } else {
              if (s.isPlayer) this.spawnFloat(s.x, s.y - 24, 'NEED $35 SHOTGUN!', '#fb7185');
              return;
            }
          }
          s.isHunting = true;
          s.isSleeping = false;
          s.path = this.nav.findPath(s.x, s.y, r.door.outX, r.door.outY, this.rooms, s, false);
          if (s.isPlayer) this.audio.play('click');
        } else {
          s.isHunting = false;
          s.isSleeping = false;
          s.claimRoomId = r.id;
          s.path = this.nav.findPath(s.x, s.y, r.bed.x, r.bed.y, this.rooms, s, false);
        }
        break;
      case 'emergencyRepair': {
        if (!r || r.doorBroken || !this.inOwnRoom(s)) return;
        if (r.doorHp >= r.doorMaxHp || r.repairCd > 0 || r.repairActiveT > 0) return;

        const nightOwlMult =
          s.isPlayer && this.activeSurvivorPerk === 'night_owl' ? 0.85 : 1;
        r.repairCd = Config.EMERGENCY_REPAIR_CD * nightOwlMult;
        r.repairActiveT = Config.EMERGENCY_REPAIR_DUR * nightOwlMult;
        r.repairHealRemaining = r.doorMaxHp * Config.EMERGENCY_REPAIR_PCT;
        r.repairSparkT = 0;

        if (s.isPlayer) this.audio.play('build');
        this.spawnParticles(r.door.x, r.door.y, '#4ade80', 9, 95);
        this.spawnFloat(r.door.x, r.door.y - 24, 'REPAIRING +30%', '#4ade80');

        // Briefly knock Monster back slightly if touching/hugging the door
        const m = this.monster;
        if (m && m.hp > 0 && Math.hypot(m.x - r.door.x, m.y - r.door.y) <= 78) {
          const pushDirX = r.door.outX - r.door.x;
          const pushDirY = r.door.outY - r.door.y;
          const pd = Math.max(1, Math.hypot(pushDirX, pushDirY));
          this.nav.moveWithCollision(
            m,
            (pushDirX / pd) * Config.EMERGENCY_REPAIR_KNOCKBACK,
            (pushDirY / pd) * Config.EMERGENCY_REPAIR_KNOCKBACK,
            this.rooms,
            true,
          );
          this.shockwaves.push({
            x: r.door.x,
            y: r.door.y,
            r: 8,
            maxR: 54,
            col: '#4ade80',
            a: 0.8,
          });
        }
        break;
      }
      case 'fireShotgun': {
        this.tryFireShotgun(s, true);
        break;
      }
      case 'selectContract': {
        if (!s.isPlayer || this.contractOffer.resolved) return;
        this.contractOffer.resolved = true;
        this.contractOffer.timer = 0;
        const contract = cmd.contractId ? getContractById(cmd.contractId) : null;
        if (contract) {
          this.contractOffer.activeId = contract.id;
          if (contract.modifiers.startCashBonus > 0) {
            s.cash += contract.modifiers.startCashBonus;
          }
          if (r && contract.modifiers.doorHpMult !== 1) {
            const mult = contract.modifiers.doorHpMult;
            r.doorMaxHp = Math.max(1, Math.round(r.doorMaxHp * mult));
            r.doorHp = Math.max(1, Math.round(r.doorHp * mult));
          }
          this.audio.play('click');
          this.spawnFloat(s.x, s.y - 34, contract.name.toUpperCase(), '#fbbf24');
          this.onEventFeed?.(`Contract active: ${contract.name}`, 'info');
        } else {
          this.contractOffer.activeId = null;
        }
        break;
      }
    }
  }

  private findNearestZombie(x: number, y: number, maxRange: number): WoodlandZombie | null {
    let best: WoodlandZombie | null = null;
    let bestD = maxRange;
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive || z.hp <= 0) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d <= bestD) {
        bestD = d;
        best = z;
      }
    }
    return best;
  }

  private tryFireShotgun(s: Survivor, manual: boolean): boolean {
    if (!s.alive || s.gunLv <= 0 || s.shootCd > 0 || s.stunT > 0) {
      return false;
    }

    const insideRoom = this.inOwnRoom(s);
    const r = s.roomId !== null ? this.rooms[s.roomId] : null;
    const m = this.monster;

    let ox = s.x + s.facing * 12;
    let oy = s.y - 14;

    // 1. Outside room: allow effortless shotgun blasts vs Cursed Woods Crawlers (works in PREP, DAY & NIGHT!)
    if (!insideRoom && !s.isSleeping) {
      const zRange = manual ? 235 : Config.WOODS_SHOTGUN_AUTO_RANGE;
      const nearZombie = this.findNearestZombie(ox, oy, zRange);
      const monsterInRange =
        this.phase !== 'PREP' && m && m.hp > 0 ? Math.hypot(m.x - ox, m.y - oy) <= 240 : false;
      const monsterDist = m ? Math.hypot(m.x - ox, m.y - oy) : Infinity;
      const zombieDist = nearZombie ? Math.hypot(nearZombie.x - ox, nearZombie.y - oy) : Infinity;

      if (nearZombie && (!monsterInRange || zombieDist <= monsterDist)) {
        this.fireShotgunPellets(s, ox, oy, nearZombie.x, nearZombie.y - 10, manual, nearZombie.id);
        return true;
      }
    }

    // 2. Monster targeting (existing behavior preserved)
    if (!m || m.hp <= 0 || this.phase === 'PREP') {
      if (manual && s.isPlayer && !insideRoom) {
        this.spawnFloat(s.x, s.y - 26, 'NO TARGET IN RANGE', '#fbbf24');
      }
      return false;
    }

    let maxRange = 240;
    if (insideRoom) {
      if (this.phase !== 'NIGHT' || !r) return false;
      ox = r.door.x;
      oy = r.door.y - 6;
      maxRange = manual ? Config.SHOTGUN_DOOR_MANUAL_RANGE : Config.SHOTGUN_DOOR_AUTO_RANGE;
    } else if (s.isSleeping) {
      return false;
    }

    const dist = Math.hypot(m.x - ox, m.y - oy);
    if (dist > maxRange) {
      if (manual && s.isPlayer) {
        this.spawnFloat(s.x, s.y - 26, 'MONSTER OUT OF RANGE', '#fbbf24');
      }
      return false;
    }

    this.fireShotgunPellets(s, ox, oy, m.x, m.y - 14, manual);
    return true;
  }

  private fireShotgunPellets(
    s: Survivor,
    ox: number,
    oy: number,
    targetX: number,
    targetY: number,
    manual: boolean,
    targetZombieId?: number,
  ): void {
    const dist = Math.max(12, Math.hypot(targetX - ox, targetY - oy));
    s.shootCd = Config.SHOTGUN_CD;
    s.fireT = 0.24;
    s.facing = targetX >= ox ? 1 : -1;
    const baseAng = Math.atan2(targetY - oy, targetX - ox);
    s.aimAngle = baseAng;

    const dmgMult = s.isPlayer ? this.getPlayerContractModifiers().damageMult : 1;
    const totalDmg = (Config.GUNS[s.gunLv]?.dmg ?? Config.GUNS[1].dmg) * dmgMult;
    const pellets = Config.SHOTGUN_PELLETS;
    const pelletDmg = totalDmg / pellets;
    const pelletKb = Config.SHOTGUN_KNOCKBACK / pellets;
    const spreadAngles = [-0.14, 0, 0.14];

    for (let i = 0; i < pellets; i++) {
      const ang = baseAng + (spreadAngles[i] ?? 0);
      const tx = ox + Math.cos(ang) * dist;
      const ty = oy + Math.sin(ang) * dist;
      this.projectiles.push({
        x: ox,
        y: oy,
        px: ox,
        py: oy,
        tx,
        ty,
        speed: 650,
        dmg: pelletDmg,
        col: '#fbbf24',
        isPlayer: s.isPlayer,
        laser: false,
        knockback: pelletKb,
        source: 'shotgun',
        targetZombieId,
        shooterId: s.id,
      });
    }

    if (s.isPlayer) {
      this.audio.play('shotgun');
      if (manual) this.shake = Math.max(this.shake, 3.2);
    }
    this.spawnParticles(ox + Math.cos(baseAng) * 10, oy + Math.sin(baseAng) * 10, '#fde047', 6, 110);
  }

  applyDamageToZombie(
    z: WoodlandZombie,
    amount: number,
    shooterId?: string,
    kbX = 0,
    kbY = 0,
  ): number {
    if (!z.alive || z.hp <= 0 || amount <= 0) return 0;
    const dealt = Math.min(z.hp, amount);
    z.hp = Math.max(0, z.hp - dealt);
    z.hitT = 0.16;
    if (shooterId && shooterId === this.getPlayerSurvivor()?.id) {
      this.stats.dmg += dealt;
    }

    if (kbX !== 0 || kbY !== 0) {
      this.nav.moveWithCollision(z, kbX * 0.6, kbY * 0.6, this.rooms, false);
      if (z.y > -14) z.y = -14;
    }
    this.spawnParticles(z.x, z.y - 8, '#84cc16', 3, 72);

    if (z.hp <= 0) {
      z.alive = false;
      const shooter = shooterId ? this.survivors.find((s) => s.id === shooterId && s.alive) : null;
      if (shooter) {
        shooter.cash += Config.WOODS_ZOMBIE_KILL_CASH;
        shooter.carriedLoot += Config.WOODS_ZOMBIE_KILL_CASH;
        if (shooter.isPlayer) {
          this.stats.cash += Config.WOODS_ZOMBIE_KILL_CASH;
          this.audio.play('cash');
        }
      }
      this.spawnParticles(z.x, z.y - 6, '#bef264', 10, 95);
      this.spawnFloat(z.x, z.y - 24, `+$${Config.WOODS_ZOMBIE_KILL_CASH}`, '#fde047');
    }
    return dealt;
  }

  /**
   * Centralized damage intake for the Monster.
   * Guarantees ALL damage from player Turrets, Traps, and Shotgun accurately increments stats.dmg.
   */
  applyDamageToMonster(
    amount: number,
    fromPlayer: boolean,
    opts?: { knockbackX?: number; knockbackY?: number; particleCol?: string },
  ): number {
    const m = this.monster;
    if (!m || m.hp <= 0 || amount <= 0) return 0;

    const dealt = Math.min(m.hp, amount);
    m.hp = Math.max(0, m.hp - dealt);
    m.hitT = 0.14;

    if (fromPlayer && this.playerRole === 'survivor') {
      this.stats.dmg += dealt;
    }

    if (opts && ((opts.knockbackX ?? 0) !== 0 || (opts.knockbackY ?? 0) !== 0)) {
      this.nav.moveWithCollision(
        m,
        opts.knockbackX ?? 0,
        opts.knockbackY ?? 0,
        this.rooms,
        true,
      );
    }

    if (opts?.particleCol) {
      this.spawnParticles(m.x, m.y - 12, opts.particleCol, 3, 75);
    }
    return dealt;
  }

  private monsterCmd(cmd: GameCommand): void {
    const m = this.monster;
    if (!m || m.hp <= 0) return;

    if (cmd.type === 'moveVec') {
      m.vx = cmd.dx;
      m.vy = cmd.dy;
      if (Math.abs(cmd.dx) > 0.1) m.facing = cmd.dx > 0 ? 1 : -1;
    } else if (cmd.type === 'attack') {
      this.monsterTryAttack(true);
    } else if (cmd.type === 'hiss') {
      if (
        !m.isPlayer &&
        !m.hunterChaseActive &&
        this.bloodBait.roomId !== null &&
        this.bloodBait.timer > 0
      ) {
        return;
      }
      m.roarT = 0.38;
      const prox = m.isPlayer ? 0.9 : Math.max(0.28, this.getMonsterThreatProximity());
      this.audio.play('roar', prox);
      this.spawnParticles(m.x, m.y - 14, '#f43f5e', 7, 88);
      this.spawnFloat(m.x, m.y - 34, 'HISS!', '#fb7185');
      this.onEventFeed?.(`${m.name} hissed and broke off the assault!`, 'info');
    } else if (cmd.type === 'useSkill' && this.phase !== 'PREP') {
      if (cmd.skill === 'roar' && m.skills.roar.cd <= 0) {
        m.skills.roar.cd = Config.SKILLS.roar.cd;
        m.roarT = 0.55;
        this.audio.play('roar');
        this.shake = 10;
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
        this.shockwaves.push({
          x: m.x,
          y: m.y,
          r: 14,
          maxR: Config.SKILLS.roar.r,
          col: '#f43f5e',
          a: 0.92,
        });
        for (const rm of this.rooms) {
          for (const sl of rm.slots) {
            if (
              sl.building &&
              (sl.building.kind === 'turret' || sl.building.kind === 'frost') &&
              Math.hypot(sl.x - m.x, sl.y - m.y) <= Config.SKILLS.roar.r
            ) {
              sl.building.stun = Config.SKILLS.roar.stun;
            }
          }
        }
        this.spawnFloat(m.x, m.y - 34, 'ROAR! TURRETS STUNNED', '#fb7185');
      } else if (cmd.skill === 'frenzy' && m.skills.frenzy.cd <= 0) {
        m.skills.frenzy.cd = Config.SKILLS.frenzy.cd;
        m.skills.frenzy.act = Config.SKILLS.frenzy.dur;
        this.audio.play('roar');
        this.shake = 6;
        this.spawnFloat(m.x, m.y - 34, 'FRENZY 2X SPEED!', '#fb923c');
      } else if (cmd.skill === 'dash' && m.skills.dash.cd <= 0) {
        m.skills.dash.cd = Config.SKILLS.dash.cd;
        m.skills.dash.act = Config.SKILLS.dash.dur;
        const heal = Math.round(m.maxHp * Config.SKILLS.dash.heal);
        m.hp = Math.min(m.maxHp, m.hp + heal);
        this.audio.play('click');
        this.spawnFloat(m.x, m.y - 34, `DASH +${heal} HP`, '#c084fc');
      }
    } else if (cmd.type === 'monsterBlackout' && this.phase !== 'PREP') {
      this.triggerMonsterBlackout();
    } else if (cmd.type === 'monsterPhantomStep' && this.phase !== 'PREP') {
      this.triggerMonsterPhantomStep();
    } else if (cmd.type === 'selectMonsterEvo') {
      if (!this.monsterEvoOffer.resolved && this.monsterEvoOffer.options.includes(cmd.evoId)) {
        this.applyMonsterEvolutionPick(cmd.evoId);
      }
    }
  }

  private applyMonsterEvolutionPick(evoId: MonsterEvoId): void {
    const m = this.monster;
    if (!m) return;
    if (!m.evolutions.includes(evoId)) {
      m.evolutions.push(evoId);
    }
    this.monsterEvoOffer.resolved = true;
    this.monsterEvoOffer.timer = 0;

    const labels: Record<MonsterEvoId, string> = {
      emp_roar: 'EMP ROAR',
      trap_stalker: 'TRAP STALKER',
      siege_breaker: 'SIEGE BREAKER',
      phantom_step: 'PHANTOM STEP',
    };
    this.audio.play('click');
    this.spawnParticles(m.x, m.y - 14, '#f43f5e', 14, 110);
    this.spawnFloat(m.x, m.y - 46, `EVO: ${labels[evoId]}!`, '#f43f5e');
    this.onEventFeed?.(`${m.name} unlocked ${labels[evoId]}!`, 'danger');
  }

  private triggerMonsterPhantomStep(): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP') return;
    if (!m.evolutions.includes('phantom_step')) return;
    if (m.phantomStepCd > 0 || m.phantomStepT > 0) return;

    m.phantomStepT = 3.0;
    m.phantomStepCd = 22.0;
    this.audio.play('roar', m.isPlayer ? 0.9 : 0.7);
    this.shockwaves.push({
      x: m.x,
      y: m.y,
      r: 12,
      maxR: 130,
      col: '#c084fc',
      a: 0.9,
    });
    this.spawnParticles(m.x, m.y - 14, '#c084fc', 14, 115);
    this.spawnFloat(m.x, m.y - 38, 'PHANTOM STEP! 3s', '#c084fc');
    this.onEventFeed?.(`${m.name} phased into PHANTOM STEP (Turret Immune 3s)!`, 'danger');
  }

  private triggerMonsterBlackout(): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP') return;
    if (m.blackoutCd > 0 || m.blackoutT > 0) return;

    m.blackoutT = 10;
    m.blackoutCd = 35;
    m.roarT = Math.max(m.roarT, 0.45);
    if (m.evolutions.includes('emp_roar')) {
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const rm = this.rooms[ri];
        for (let si = 0; si < rm.slots.length; si++) {
          const b = rm.slots[si].building;
          if (b && b.kind === 'turret') {
            b.stun = Math.max(b.stun, 4.0);
          }
        }
      }
      this.spawnFloat(m.x, m.y - 54, 'EMP ROAR! TURRETS DISABLED 4s', '#38bdf8');
    }
    this.audio.play('roar', m.isPlayer ? 1.0 : 0.85);
    this.shake = Math.max(this.shake, 7.5);
    this.shockwaves.push({
      x: m.x,
      y: m.y,
      r: 18,
      maxR: 220,
      col: '#7c3aed',
      a: 0.9,
    });
    this.spawnFloat(m.x, m.y - 38, 'BLACKOUT SHROUD! 10s', '#c084fc');
    this.onBanner?.('BLACKOUT SHROUD — LIGHTS OUT!', 'night');
    this.onEventFeed?.(`${m.name} unleashed BLACKOUT SHROUD (10s)!`, 'danger');
  }

  private eliminateSurvivor(s: Survivor, deathMessage: string): void {
    if (!s.alive) return;
    s.alive = false;
    s.state = 'DEAD';

    const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
    const dropInsideRoom = Boolean(rm && (this.inRoom(s.x, s.y, rm) || rm.doorBroken));
    const dropX = dropInsideRoom && rm ? rm.x + rm.w * 0.5 : s.x;
    const dropY = dropInsideRoom && rm ? rm.y + rm.h * 0.5 : s.y;
    const spillCash = Math.max(40, Math.floor(s.cash));
    const spillEmeralds = Math.max(0, Math.floor(s.emeralds));
    s.cash = 0;
    s.emeralds = 0;

    this.ruinLoot.push({
      id: this.nextRuinLootId++,
      x: dropX,
      y: dropY,
      cash: spillCash,
      emeralds: spillEmeralds,
    });

    const m = this.monster;
    if (m && m.hp > 0) {
      m.evolutionStage += 1;
      m.scale = Number((1 + m.evolutionStage * 0.08).toFixed(4));
      this.shockwaves.push({
        x: m.x,
        y: m.y,
        r: 10,
        maxR: 84,
        col: '#f43f5e',
        a: 0.9,
      });
      this.spawnFloat(m.x, m.y - 42, `EVOLVED STAGE ${m.evolutionStage}!`, '#f43f5e');
      this.onEventFeed?.(`${m.name} evolved (Stage ${m.evolutionStage})!`, 'danger');

      if (m.evolutionStage === 1 || m.evolutionStage === 2) {
        if (!this.monsterEvoOffer.resolved && this.monsterEvoOffer.options.length > 0) {
          const prevPick =
            this.monsterEvoOffer.options[Math.random() < 0.5 ? 0 : 1] ??
            this.monsterEvoOffer.options[0];
          this.applyMonsterEvolutionPick(prevPick);
        }
        const tier: 1 | 2 = m.evolutionStage === 1 ? 1 : 2;
        const opts = tier === 1 ? TIER1_EVOS : TIER2_EVOS;
        if (m.isPlayer) {
          this.monsterEvoOffer = {
            tier,
            options: [opts[0], opts[1]],
            timer: 4.0,
            resolved: false,
          };
        } else {
          const pick = opts[Math.random() < 0.5 ? 0 : 1];
          this.applyMonsterEvolutionPick(pick);
        }
      }
    }

    if (s.isPlayer) {
      this.endMatch('monster', deathMessage);
    }
  }

  private monsterTryAttack(manual: boolean): void {
    const m = this.monster;
    if (!m || m.hp <= 0 || this.phase === 'PREP' || m.atkCd > 0) return;

    const frenzy = m.skills.frenzy.act > 0;
    const baseCd = Config.MONSTERS[m.lv].atkCd;
    const slowMult = m.slowT > 0 ? 1 / Math.max(0.45, 1 - m.slowPct) : 1;
    const cd = (frenzy ? baseCd * 0.58 : baseCd) * slowMult;
    const dmg = Math.round(m.dmg * (frenzy ? 1.25 : 1));
    const doorDmg = dmg;

    // 1. Check vulnerable survivors in melee range
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      const inSafeRoom = this.inOwnRoom(s) && s.roomId !== null && !this.rooms[s.roomId].doorBroken;
      if (inSafeRoom || (this.phase === 'DAY' && this.inOwnRoom(s))) continue;

      if (Math.hypot(s.x - m.x, s.y - m.y) <= 50) {
        m.atkCd = cd;
        m.atkAnimT = 0.28;
        m.facing = s.x >= m.x ? 1 : -1;
        const lDist = Math.max(1, Math.hypot(s.x - m.x, s.y - m.y));
        m.lungeX = ((s.x - m.x) / lDist) * 16;
        m.lungeY = ((s.y - m.y) / lDist) * 16;
        s.hp -= dmg;
        s.hitT = 0.28;
        this.audio.play('bang');
        this.shake = Math.max(this.shake, 7);
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
        this.slashArcs.push({
          x: s.x,
          y: s.y - 10,
          ang: Math.atan2(s.y - m.y, s.x - m.x),
          life: 0.22,
          maxLife: 0.22,
        });
        this.spawnParticles(s.x, s.y, '#ef4444', 10, 110);
        this.spawnFloat(s.x, s.y - 24, `-${dmg}`, '#fb7185');
        this.addMonsterXp(Config.MONSTER_KILL_XP);
        if (m.isPlayer) this.stats.dmg += dmg;

        if (s.hp <= 0) {
          this.stats.kills++;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
          this.spawnFloat(s.x, s.y - 32, `${s.name} ELIMINATED!`, '#f43f5e');
          this.onEventFeed?.(`${s.name} was eliminated!`, 'danger');
          this.eliminateSurvivor(s, 'You were caught by the nightmare.');
        }
        return;
      }
    }

    // 2. Check room doors (only during NIGHT)
    if (this.phase === 'NIGHT') {
      const baitDoorFilter =
        !m.isPlayer &&
        !m.hunterChaseActive &&
        this.bloodBait.roomId !== null &&
        this.bloodBait.timer > 0
          ? this.bloodBait.roomId
          : null;
      for (let ri = 0; ri < this.rooms.length; ri++) {
        const rm = this.rooms[ri];
        if (rm.doorBroken || rm.ownerId === null) continue;
        if (baitDoorFilter !== null && rm.id !== baitDoorFilter) continue;
        if (Math.hypot(rm.door.x - m.x, rm.door.y - m.y) <= 66) {
          m.atkCd = cd;
          m.atkAnimT = 0.28;
          m.facing = rm.door.x >= m.x ? 1 : -1;
          const dDist = Math.max(1, Math.hypot(rm.door.x - m.x, rm.door.y - m.y));
          m.lungeX = ((rm.door.x - m.x) / dDist) * 18;
          m.lungeY = ((rm.door.y - m.y) / dDist) * 18;

          let actualDoorDmg = doorDmg;
          let siegeProc = false;
          if (m.evolutions.includes('siege_breaker')) {
            m.siegeHitCount += 1;
            if (m.siegeHitCount % 4 === 0) {
              actualDoorDmg = doorDmg * 2;
              siegeProc = true;
            }
          }

          rm.doorHp = Math.max(0, rm.doorHp - actualDoorDmg);
          rm.doorFlash = 1;
          rm.doorRecoil = 1;

          const pSurv = this.getPlayerSurvivor();
          let owner: Survivor | null = null;
          for (let si = 0; si < this.survivors.length; si++) {
            if (this.survivors[si].id === rm.ownerId) {
              owner = this.survivors[si];
              break;
            }
          }
          const ownerLabel = owner ? (owner.isPlayer ? 'YOUR' : `${owner.name}'s`) : 'a';
          const isPlayerRoom = Boolean(pSurv && pSurv.roomId === rm.id);
          const distToPlayer = pSurv ? Math.hypot(rm.door.x - pSurv.x, rm.door.y - pSurv.y) : 0;
          const soundIntensity =
            m.isPlayer || isPlayerRoom
              ? 1.0
              : Math.max(0.22, 1 - distToPlayer / 680);

          if (isPlayerRoom && pSurv) {
            const kdx = pSurv.x - rm.door.x;
            const kdy = pSurv.y - rm.door.y;
            const kd = Math.max(1, Math.hypot(kdx, kdy));
            this.shakeDirX = (kdx / kd) * (siegeProc ? 14 : 9);
            this.shakeDirY = (kdy / kd) * (siegeProc ? 14 : 9);
            this.doorThreatFlash = 1.0;
          }

          if (siegeProc) {
            this.defenderShakeT = 0.55;
            this.shake = Math.max(this.shake, isPlayerRoom || m.isPlayer ? 12 : 6.5);
            this.spawnFloat(rm.door.x, rm.door.y - 38, 'SIEGE BREAKER 2X!', '#f43f5e');
          } else {
            this.shake = Math.max(
              this.shake,
              isPlayerRoom || m.isPlayer ? 7.5 : distToPlayer < 360 ? 3.5 : 0,
            );
          }
          this.slashArcs.push({
            x: rm.door.x,
            y: rm.door.y,
            ang: Math.atan2(rm.door.y - m.y, rm.door.x - m.x),
            life: 0.24,
            maxLife: 0.24,
          });
          // Flying wood splinters or metal sparks based on door tier
          const sparkCol = rm.doorLv >= 2 ? '#fde047' : '#d97706';
          this.spawnParticles(rm.door.x, rm.door.y, sparkCol, 6, 105);
          this.spawnParticles(rm.door.x, rm.door.y, '#fb923c', 5, 85);
          this.spawnFloat(rm.door.x, rm.door.y - 24, `-${actualDoorDmg}`, '#fda4af');
          this.addMonsterXp(Config.MONSTER_DOOR_XP);
          if (m.isPlayer) this.stats.dmg += actualDoorDmg;

          if (rm.doorHp <= 0) {
            rm.doorBroken = true;
            if (m.isPlayer) {
              this.stats.doorsBreached += 1;
            }
            this.audio.play('breach', soundIntensity);
            this.shake = 12;
            if (isPlayerRoom) this.doorThreatFlash = 1.0;
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
            this.spawnParticles(rm.door.x, rm.door.y, '#fbbf24', 16, 145);
            this.spawnFloat(rm.door.x, rm.door.y - 32, 'DOOR BREACHED!', '#f43f5e');
            this.onEventFeed?.(`${ownerLabel} door was BREACHED!`, 'danger');
          } else {
            this.audio.play('bang', soundIntensity);
            if (this.doorFeedCd[rm.id] <= 0) {
              this.doorFeedCd[rm.id] = 4.5;
              this.onEventFeed?.(`${m.name} is attacking ${ownerLabel} door!`, 'warn');
            }
          }
          return;
        }
      }
    } else if (manual && m.isPlayer) {
      this.spawnFloat(m.x, m.y - 30, 'DOORS LOCKED AT DAWN!', '#fde047');
    }
  }

  private addMonsterXp(v: number): void {
    const m = this.monster;
    if (!m || m.lv >= 4) return;
    m.xp += v;
    const need = Config.MONSTERS[m.lv].xp;
    if (m.xp >= need) {
      m.xp -= need;
      m.lv++;
      const cfg = Config.MONSTERS[m.lv];
      // Never full-heal on evolution: raise max HP and grant only a flat +18% max HP heal
      m.maxHp = cfg.hp;
      m.hp = Math.min(m.maxHp, m.hp + Math.round(cfg.hp * Config.MONSTER_EVOLVE_HEAL_PCT));
      m.dmg = cfg.dmg;
      m.speed = cfg.spd;
      this.audio.play('day');
      this.shockwaves.push({
        x: m.x,
        y: m.y,
        r: 10,
        maxR: 90,
        col: '#fb923c',
        a: 0.9,
      });
      this.spawnFloat(m.x, m.y - 38, `MONSTER LV.${m.lv + 1}!`, '#fb923c');
      this.onEventFeed?.(`Monster evolved to LV.${m.lv + 1}!`, 'danger');
    }
  }

  inRoom(x: number, y: number, r: Room): boolean {
    return x >= r.x + 6 && x <= r.x + r.w - 6 && y >= r.y + 6 && y <= r.y + r.h - 6;
  }

  inOwnRoom(s: Survivor): boolean {
    return s.roomId !== null && this.inRoom(s.x, s.y, this.rooms[s.roomId]);
  }

  isSafelyInLockedRoom(s: Survivor): boolean {
    if (!s.alive || s.roomId === null) return false;
    const r = this.rooms[s.roomId];
    return Boolean(r && !r.doorBroken && this.inRoom(s.x, s.y, r));
  }

  update(rawDt: number): void {
    const dt = Math.min(Math.max(0, rawDt), Config.MAX_DT);
    if (this.mode === 'PAUSED') return;

    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    this.shakeDirX *= Math.exp(-14 * dt);
    this.shakeDirY *= Math.exp(-14 * dt);
    if (this.doorThreatFlash > 0) this.doorThreatFlash = Math.max(0, this.doorThreatFlash - dt * 2.1);
    for (let i = 0; i < this.doorFeedCd.length; i++) {
      if (this.doorFeedCd[i] > 0) this.doorFeedCd[i] = Math.max(0, this.doorFeedCd[i] - dt);
    }

    if (this.nightfallAlert) {
      this.nightfallAlert.timer -= dt;
      this.nightfallAlert.flash = Math.max(0, this.nightfallAlert.flash - dt * 2.2);
      if (this.nightfallAlert.timer <= 0) {
        this.nightfallAlert = null;
      }
    }

    this.updateFX(dt);

    if (this.mode !== 'PLAYING') {
      this.dangerIntensity *= Math.exp(-5 * dt);
      this.audio.updateProximity(dt, 0, false, false);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    this.matchTimer -= dt;
    this.phaseTimer -= dt;
    this.stats.time += dt;
    this.stats.survivalSec = Math.floor(this.stats.time);
    if (this.defenderShakeT > 0) {
      this.defenderShakeT = Math.max(0, this.defenderShakeT - dt);
    }
    if (!this.contractOffer.resolved) {
      this.contractOffer.timer = Math.max(0, this.contractOffer.timer - dt);
      if (this.contractOffer.timer <= 0) {
        this.contractOffer.resolved = true;
      }
    }
    if (!this.monsterEvoOffer.resolved) {
      this.monsterEvoOffer.timer = Math.max(0, this.monsterEvoOffer.timer - dt);
      if (this.monsterEvoOffer.timer <= 0) {
        const opts = this.monsterEvoOffer.options;
        if (opts.length > 0) {
          const pick = opts[Math.random() < 0.5 ? 0 : 1] ?? opts[0];
          this.applyMonsterEvolutionPick(pick);
        } else {
          this.monsterEvoOffer.resolved = true;
        }
      }
    }

    if (this.matchTimer <= 0) {
      this.endMatch('survivors', 'Dawn broke for good! Survivors outlasted the nightmare.');
      return;
    }

    // 10-second Extraction Panic warning when outside room in the woods before Nightfall
    if ((this.phase === 'PREP' || this.phase === 'DAY') && this.phaseTimer <= Config.EXTRACTION_PANIC_SEC) {
      const pSurv = this.getPlayerSurvivor();
      if (
        pSurv &&
        pSurv.alive &&
        !this.inOwnRoom(pSurv) &&
        (pSurv.y < 0 || pSurv.roomId !== null) &&
        !this.extractionWarnSent
      ) {
        this.extractionWarnSent = true;
        this.onBanner?.('NIGHT IN 10s — GET TO YOUR ROOM!', 'night');
      }
    }

    if (this.phase === 'DAY' && this.phaseTimer <= 7 && !this.dayWarnSent) {
      this.dayWarnSent = true;
      if (!this.extractionWarnSent) {
        this.onBanner?.('SUNSET IN 7s — RETURN TO ROOMS!', 'night');
      }
    }

    if (this.phaseTimer <= 0) {
      this.supplyDropSpawnedThisPhase = false;
      if (this.phase === 'PREP') {
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
        this.nightCount += 1;
        this.nightEventTriggeredThisNight = false;
        this.extractionWarnSent = false;
        this.audio.setPhaseAtmosphere('NIGHT', true);
        this.audio.play('night');
        this.shake = 9.2; // ~0.35s dramatic rumble
        this.nightfallAlert = {
          title: 'NIGHT FALLS',
          subtitle: 'MONSTER RELEASED',
          timer: 2.2,
          duration: 2.2,
          flash: 1.0,
        };
      } else if (this.phase === 'NIGHT') {
        this.phase = 'DAY';
        this.phaseTimer = Config.DAY_TIME;
        this.dayCount += 1;
        this.nightEvent = null;
        this.nightEventTelegraph = null;
        this.greedPacks = [];
        this.nightEventTriggeredThisNight = false;
        this.dayWarnSent = false;
        this.extractionWarnSent = false;
        for (let si = 0; si < this.survivors.length; si++) {
          const s = this.survivors[si];
          s.enteredWoodsThisPhase = false;
          s.closeCallClaimed = false;
        }
        this.spawnWoodsWave();
        this.audio.setPhaseAtmosphere('DAY', true);
        this.audio.play('day');
        this.onBanner?.('DAWN — LOOT THE WOODS!', 'day');
        if (this.dayCount === 2) {
          this.onEventFeed?.('BLACK MARKET SABOTAGE ARSENAL UNLOCKED!', 'warn');
        }
      } else {
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
        this.nightCount += 1;
        this.nightEventTriggeredThisNight = false;
        this.extractionWarnSent = false;
        this.audio.setPhaseAtmosphere('NIGHT', true);
        this.audio.play('night');
        this.shake = 9.0;
        this.nightfallAlert = {
          title: 'NIGHT RETURNS',
          subtitle: 'TAKE COVER',
          timer: 2.2,
          duration: 2.2,
          flash: 0.9,
        };
      }
    }

    // Cursed Night Events (Night 2+): 1 random event mid-night, 1s telegraph -> 15s active, no consecutive repeats
    if (this.phase === 'NIGHT') {
      if (
        this.nightCount >= 2 &&
        !this.nightEventTriggeredThisNight &&
        !this.nightEventTelegraph &&
        !this.nightEvent &&
        this.phaseTimer <= Config.NIGHT_TIME - 12
      ) {
        this.nightEventTriggeredThisNight = true;
        let chosen: NightEventId = NIGHT_EVENT_POOL[0];
        let validCount = 0;
        for (let i = 0; i < NIGHT_EVENT_POOL.length; i++) {
          if (NIGHT_EVENT_POOL[i] !== this.lastNightEventId) validCount++;
        }
        let targetIdx = Math.floor(Math.random() * Math.max(1, validCount));
        for (let i = 0; i < NIGHT_EVENT_POOL.length; i++) {
          const candidate = NIGHT_EVENT_POOL[i];
          if (candidate === this.lastNightEventId) continue;
          if (targetIdx === 0) {
            chosen = candidate;
            break;
          }
          targetIdx--;
        }
        this.nightEventTelegraph = { id: chosen, timer: 1.0 };
        this.onBanner?.('CURSED OMEN STIRRING...', 'night');
        this.onEventFeed?.('A Cursed Night Event is manifesting (1s)!', 'warn');
      }
      if (this.nightEventTelegraph) {
        this.nightEventTelegraph.timer -= dt;
        if (this.nightEventTelegraph.timer <= 0) {
          const evId = this.nightEventTelegraph.id;
          this.nightEventTelegraph = null;
          this.activateNightEvent(evId);
        }
      }
      if (this.nightEvent) {
        this.nightEvent.timer -= dt;
        if (this.nightEvent.timer <= 0) {
          if (this.nightEvent.id === 'greed_fog') {
            this.greedPacks = [];
          }
          this.nightEvent = null;
        }
      }
    }

    if (
      !this.supplyDropSpawnedThisPhase &&
      (!this.supplyDrop || !this.supplyDrop.active) &&
      ((this.phase === 'PREP' && this.phaseTimer <= 5.0) ||
        (this.phase === 'DAY' && this.phaseTimer <= Config.DAY_TIME * 0.5))
    ) {
      this.spawnSupplyDrop();
    }

    if (this.dayCount >= 2 && this.phase !== 'PREP') {
      this.aiSabotageCheckT -= dt;
      if (this.aiSabotageCheckT <= 0) {
        this.aiSabotageCheckT = 2.5;
        this.updateAiSabotage();
      }
    }

    // Smooth proximity threat & dynamic NIGHT heartbeat audio
    const prox = this.phase === 'NIGHT' ? this.getMonsterThreatProximity() : 0;
    const targetDanger = Math.max(prox, this.doorThreatFlash);
    this.dangerIntensity += (targetDanger - this.dangerIntensity) * Math.min(1, dt * 6);
    this.audio.updateProximity(dt, prox, this.phase === 'NIGHT', true);

    this.updateSurvivors(dt);
    this.updateWoods(dt);
    this.updateSupplyDropAndRuinLoot(dt);
    this.updateRooms(dt);
    const baitActivated = updateBloodBaitSystem(
      dt,
      this.bloodBaitOrbs,
      this.bloodBait,
      this.monster,
      this.rooms,
      this.survivors,
      this.getBlackMarketHooks(),
    );
    if (baitActivated) {
      this.baitNavCache.path = [];
      this.baitNavCache.roomId = null;
      this.baitNavCache.repathT = 0;
    }
    this.updateMonster(dt);
    this.updateProjectiles(dt);

    if (this.monster && this.monster.hp <= 0) {
      this.endMatch('survivors', 'The monster was defeated! You survived the night.');
    } else if (this.survivors.length > 0) {
      let anyAlive = false;
      for (let i = 0; i < this.survivors.length; i++) {
        if (this.survivors[i].alive) {
          anyAlive = true;
          break;
        }
      }
      if (!anyAlive) {
        this.endMatch('monster', 'All survivors were eliminated.');
      }
    }
  }

  private activateNightEvent(id: NightEventId): void {
    this.lastNightEventId = id;
    this.nightEvent = { id, timer: 15.0 };
    if (id === 'greed_fog') {
      this.greedPacks.push(
        { id: this.nextGreedPackId++, x: Config.CENTER_X, y: 360, cash: 120, emeralds: 1 },
        { id: this.nextGreedPackId++, x: Config.CENTER_X, y: 880, cash: 120, emeralds: 1 },
      );
      this.spawnParticles(Config.CENTER_X, 360, '#facc15', 10, 90);
      this.spawnParticles(Config.CENTER_X, 880, '#34d399', 10, 90);
      this.onBanner?.('GREED FOG — CORRIDOR PACKS SPAWNED!', 'night');
      this.onEventFeed?.('CURSED NIGHT: GREED FOG spawned 2 high-value corridor packs!', 'warn');
    } else if (id === 'door_rust') {
      this.onBanner?.('DOOR RUST — REPAIR DRONES AT 50%!', 'night');
      this.onEventFeed?.('CURSED NIGHT: DOOR RUST halves Repair Drone efficiency (15s)!', 'danger');
    } else {
      this.onBanner?.('BLOOD MOON — 2X CASH & FRENZY!', 'night');
      this.onEventFeed?.(
        'CURSED NIGHT: BLOOD MOON! Monster +15% SPD, Turrets +20% Fire Rate, 2X Cash (15s)!',
        'danger',
      );
    }
    this.audio.play('roar', 0.65);
  }

  private updateAiSabotage(): void {
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (s.isPlayer || !s.alive || s.roomId === null) continue;
      const rm = this.rooms[s.roomId];
      if (!rm) continue;

      if (!rm.blackMarketRepaired) {
        if (s.cash >= Config.BLACK_MARKET_REPAIR_COST + 80 && Math.random() < 0.45) {
          this.dispatch(s.id, { type: 'repairBlackMarket' });
        }
        continue;
      }

      let hasActiveMimic = false;
      for (let ci = 0; ci < this.mimicCrates.length; ci++) {
        if (this.mimicCrates[ci].ownerId === s.id) {
          hasActiveMimic = true;
          break;
        }
      }
      if (s.emeralds >= 1 && s.mimicCrateCd <= 0 && !hasActiveMimic && Math.random() < 0.65) {
        this.dispatch(s.id, { type: 'sabotageMimicCrate' });
        continue;
      }

      const pcCost = getPowerCutCost(s.powerCutUses);
      if (s.powerCutCd <= 0 && s.cash >= pcCost + 55 && Math.random() < 0.5) {
        let targetRoomId: number | null = null;
        for (let ri = 0; ri < this.rooms.length; ri++) {
          const targetRm = this.rooms[ri];
          if (targetRm.id === rm.id || targetRm.ownerId === null || targetRm.powerCutT > 0) continue;
          let ownerAlive = false;
          for (let oi = 0; oi < this.survivors.length; oi++) {
            if (this.survivors[oi].id === targetRm.ownerId && this.survivors[oi].alive) {
              ownerAlive = true;
              break;
            }
          }
          if (ownerAlive) {
            targetRoomId = targetRm.id;
            break;
          }
        }
        if (targetRoomId !== null) {
          this.dispatch(s.id, { type: 'sabotagePowerCut', targetRoomId });
        }
      }
    }
  }

  private updateSurvivors(dt: number): void {
    const m = this.monster;
    for (let si = 0; si < this.survivors.length; si++) {
      const s = this.survivors[si];
      if (!s.alive) continue;
      if (s.hitT > 0) s.hitT = Math.max(0, s.hitT - dt);
      if (s.fireT > 0) s.fireT = Math.max(0, s.fireT - dt);
      if (s.shootCd > 0) s.shootCd -= dt;
      if (s.bloodBaitCd > 0) s.bloodBaitCd = Math.max(0, s.bloodBaitCd - dt);
      if (s.powerCutCd > 0) s.powerCutCd = Math.max(0, s.powerCutCd - dt);
      if (s.mimicCrateCd > 0) s.mimicCrateCd = Math.max(0, s.mimicCrateCd - dt);
      if (s.stunT > 0) s.stunT = Math.max(0, s.stunT - dt);
      if (s.sirenT > 0) {
        s.sirenT = Math.max(0, s.sirenT - dt);
        if (Math.random() < 0.35) {
          this.spawnParticles(s.x, s.y - 18, '#ef4444', 1, 45);
        }
      }
      if (s.trapStalkerTrailT > 0) {
        s.trapStalkerTrailT = Math.max(0, s.trapStalkerTrailT - dt);
        s.trapStalkerTickT -= dt;
        if (s.trapStalkerTickT <= 0) {
          s.trapStalkerTickT = 0.45;
          this.crimsonFootprints.push({
            id: this.nextFootprintId++,
            x: s.x,
            y: s.y,
            survivorId: s.id,
            timer: 8.0,
          });
        }
      }
      if (s.stepAudioT > 0) s.stepAudioT -= dt;

      const prevX = s.x;
      const prevY = s.y;
      let wantsMove = false;

      const baseSpeed = s.isPlayer
        ? s.speed * this.getPlayerContractModifiers().moveSpeedMult
        : s.speed;
      const moveSpeed = s.y < 0 ? baseSpeed * Config.WOODS_SPEED_MULT : baseSpeed;

      if (s.stunT > 0) {
        s.vx = 0;
        s.vy = 0;
        s.path = [];
      } else if (s.path.length > 0) {
        wantsMove = true;
        const wp = s.path[0];
        const dx = wp.x - s.x;
        const dy = wp.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d < 10) {
          s.path.shift();
          if (s.path.length === 0 && s.claimRoomId !== null) {
            const rr = this.rooms[s.claimRoomId];
            if (rr && (rr.ownerId === null || rr.ownerId === s.id)) {
              this.claimRoomForSurvivor(s, rr);
            }
            s.claimRoomId = null;
          }
        } else {
          const step = moveSpeed * dt;
          this.nav.moveWithCollision(s, (dx / d) * step, (dy / d) * step, this.rooms, false);
          if (Math.abs(dx) > 2) s.facing = dx > 0 ? 1 : -1;
          s.aimAngle = Math.atan2(dy, dx);
        }
      } else {
        const mag = Math.hypot(s.vx, s.vy);
        if (mag > 0.05) {
          wantsMove = true;
          const nx = s.vx / Math.max(1, mag);
          const ny = s.vy / Math.max(1, mag);
          this.nav.moveWithCollision(s, nx * moveSpeed * dt, ny * moveSpeed * dt, this.rooms, false);
          if (Math.abs(nx) > 0.1) s.facing = nx > 0 ? 1 : -1;
          s.aimAngle = Math.atan2(ny, nx);
        }
      }

      if (s.y < 0) {
        s.enteredWoodsThisPhase = true;
      } else if (this.inOwnRoom(s)) {
        if (
          s.isPlayer &&
          s.enteredWoodsThisPhase &&
          !s.closeCallClaimed &&
          (this.phase === 'PREP' || this.phase === 'DAY') &&
          this.phaseTimer > 0 &&
          this.phaseTimer <= Config.CLOSE_CALL_SEC
        ) {
          s.closeCallClaimed = true;
          s.cash += Config.CLOSE_CALL_BONUS;
          this.stats.cash += Config.CLOSE_CALL_BONUS;
          this.audio.play('cash');
          this.spawnParticles(s.x, s.y - 12, '#facc15', 12, 95);
          this.spawnFloat(s.x, s.y - 34, `CLOSE CALL! +$${Config.CLOSE_CALL_BONUS}`, '#fde047');
          this.onBanner?.(`CLOSE CALL! +$${Config.CLOSE_CALL_BONUS} BONUS`, 'day');
          this.onEventFeed?.(`CLOSE CALL! +$${Config.CLOSE_CALL_BONUS} BONUS`, 'info');
        }
        s.carriedLoot = 0;
      }

      // Anti-Stuck Watchdog
      if (wantsMove) {
        s.stuckTimer += dt;
        if (s.stuckTimer >= 0.4) {
          if (Math.hypot(s.x - s.lastCheckX, s.y - s.lastCheckY) < 4) {
            if (s.y >= 0) {
              const t = this.nav.toTile(s.x, s.y);
              const ctr = this.nav.tileCenter(t.c, t.r);
              s.x += (ctr.x - s.x) * 0.5;
              s.y += (ctr.y - s.y) * 0.5;
            }
            if (s.path.length > 0) {
              const dest = s.path[s.path.length - 1];
              s.path = this.nav.findPath(s.x, s.y, dest.x, dest.y, this.rooms, s, false);
            }
          }
          s.lastCheckX = s.x;
          s.lastCheckY = s.y;
          s.stuckTimer = 0;
        }
      } else {
        s.stuckTimer = 0;
        s.lastCheckX = s.x;
        s.lastCheckY = s.y;
      }

      // Auto-claim empty room if walked inside
      if (s.roomId === null) {
        for (const rm of this.rooms) {
          if (rm.ownerId === null && this.inRoom(s.x, s.y, rm)) {
            this.claimRoomForSurvivor(s, rm);
            break;
          }
        }
      }

      // Strict Animation State Machine + Procedural Movement Juice
      const distMoved = Math.hypot(s.x - prevX, s.y - prevY);
      const speedNow = distMoved / Math.max(0.001, dt);
      s.facingSmooth += (s.facing - s.facingSmooth) * Math.min(1, dt * 16);
      const targetSpeedNorm = Math.min(1, speedNow / Math.max(1, baseSpeed));
      s.speedNorm += (targetSpeedNorm - s.speedNorm) * Math.min(1, dt * 12);

      const distToBed =
        s.roomId !== null
          ? Math.hypot(s.x - this.rooms[s.roomId].bed.x, s.y - this.rooms[s.roomId].bed.y)
          : 999;

      if (speedNow >= 2 || s.path.length > 0 || s.isHunting) {
        s.isSleeping = false;
      } else if (s.roomId !== null && distToBed < 24 && speedNow < 2) {
        s.isSleeping = true;
        s.x += (this.rooms[s.roomId].bed.x - s.x) * Math.min(1, dt * 16);
        s.y += (this.rooms[s.roomId].bed.y - s.y) * Math.min(1, dt * 16);
      }

      if (s.hitT > 0) {
        s.state = 'HURT';
      } else if (s.fireT > 0) {
        s.state = 'SHOOT';
      } else if (s.isSleeping && speedNow < 2 && distToBed < 24) {
        s.state = 'SLEEP';
      } else if (speedNow >= 2 || s.path.length > 0) {
        s.state = 'WALK';
        s.walkPhase += Math.max(dt * 8.5, distMoved * 0.085);
        if (s.dustT > 0) s.dustT -= dt;
        if (s.dustT <= 0 && speedNow > 25) {
          s.dustT = 0.16;
          this.spawnParticles(s.x, s.y + 7, '#cbd5e1', 1, 22);
        }
        if (s.isPlayer && s.stepAudioT <= 0) {
          s.stepAudioT = 0.28;
          this.audio.play('step');
        }
      } else if (s.isHunting && s.gunLv > 0) {
        s.state = 'AIM';
      } else {
        s.state = 'IDLE';
      }

      // Economy + Rising +$X Gold Floats while Resting in Bed
      if (s.roomId !== null) {
        const rate = this.getIncomeRate(s);
        const earnedDt = rate * dt;
        s.incAcc += earnedDt;
        if (s.incAcc >= 1) {
          const whole = Math.floor(s.incAcc);
          s.cash += whole;
          s.incAcc -= whole;
          if (s.isPlayer) this.stats.cash += whole;
        }
        if (s.isSleeping) {
          const bloodMoonIncMult =
            this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0 ? 2 : 1;
          const bedInc =
            Config.BEDS[this.rooms[s.roomId].bedLv].inc *
            (s.isPlayer ? this.getPlayerContractModifiers().incomeMult : 1) *
            bloodMoonIncMult;
          s.incomePopAcc += bedInc * dt;
          s.incomePopT += dt;
          if (s.incomePopT >= 1.25 && s.incomePopAcc >= 1) {
            const popVal = Math.round(s.incomePopAcc);
            s.incomePopAcc = 0;
            s.incomePopT = 0;
            if (s.isPlayer) {
              const bedPos = this.rooms[s.roomId].bed;
              this.spawnFloat(
                bedPos.x + (Math.random() - 0.5) * 14,
                bedPos.y - 26,
                `+$${popVal}`,
                '#facc15',
              );
              this.spawnParticles(bedPos.x, bedPos.y - 10, '#fde047', 2, 26);
            }
          }
        } else {
          s.incomePopT = 0;
          s.incomePopAcc = 0;
        }
      }

      // Shotgun Auto-Fire:
      // 1) During NIGHT inside own room: blast through the door grate when Monster approaches door
      // 2) Outside room: effortlessly auto-fire at nearby Woodland Zombies (all phases!) or Monster (DAY/NIGHT)
      if (s.gunLv > 0 && s.shootCd <= 0) {
        if (this.inOwnRoom(s) && this.phase === 'NIGHT' && m && m.hp > 0) {
          this.tryFireShotgun(s, false);
        } else if (!s.isSleeping && !this.inOwnRoom(s)) {
          this.tryFireShotgun(s, false);
        }
      }
    }
  }

  /**
   * Cursed Woods simulation:
   * - Glowing Supply Crate pickup (cash bursts, $120 Gold Stash, +1 Free Door Upgrade)
   * - Lightweight direct-steering Woodland Zombies (Crawlers, hard-capped <= 8, zero heavy A*)
   */
  private updateWoods(dt: number): void {
    // 1. Supply Crates pickup & open fade animation
    for (let i = 0; i < this.lootCrates.length; i++) {
      const c = this.lootCrates[i];
      if (c.opened) {
        if (c.openAnim > 0) c.openAnim = Math.max(0, c.openAnim - dt * 2.4);
        continue;
      }
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        const hasVulture = s.isPlayer && this.activeSurvivorPerk === 'vulture';
        const pickupRadius = hasVulture ? 34 * 1.1 : 34;
        if (Math.hypot(s.x - c.x, s.y - c.y) <= pickupRadius) {
          c.opened = true;
          c.openAnim = 1.0;
          if (s.isPlayer) {
            this.stats.cratesLooted += 1;
            this.audio.play('cash');
          }
          const cashVal = hasVulture ? Math.round(c.value * 1.1) : c.value;

          if (c.kind === 'free_door') {
            const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
            const nd = rm ? Config.DOORS[rm.doorLv + 1] : undefined;
            if (rm && nd && !rm.doorBroken) {
              rm.doorLv++;
              const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
              const scaledHp = Math.max(1, Math.round(nd.hp * mult));
              rm.doorMaxHp = scaledHp;
              rm.doorHp = scaledHp;
              s.carriedLoot += c.value;
              this.spawnParticles(c.x, c.y - 6, '#38bdf8', 12, 105);
              this.spawnFloat(c.x, c.y - 24, '+1 FREE DOOR UPGRADE!', '#7dd3fc');
              if (s.isPlayer) {
                this.onEventFeed?.(`Looted +1 FREE DOOR UPGRADE (LV.${rm.doorLv + 1})!`, 'info');
              }
            } else {
              s.cash += cashVal;
              s.carriedLoot += cashVal;
              if (s.isPlayer) this.stats.cash += cashVal;
              this.spawnParticles(c.x, c.y - 6, '#facc15', 12, 100);
              this.spawnFloat(c.x, c.y - 24, `+$${cashVal} STASH!`, '#fde047');
            }
          } else if (c.kind === 'gold_stash') {
            s.cash += cashVal;
            s.carriedLoot += cashVal;
            if (s.isPlayer) {
              this.stats.cash += cashVal;
              this.onEventFeed?.(`Looted +$${cashVal} GOLD STASH!`, 'info');
            }
            this.spawnParticles(c.x, c.y - 6, '#facc15', 14, 110);
            this.spawnFloat(c.x, c.y - 24, `+$${cashVal} GOLD STASH!`, '#fde047');
          } else {
            s.cash += cashVal;
            s.carriedLoot += cashVal;
            if (s.isPlayer) this.stats.cash += cashVal;
            this.spawnParticles(c.x, c.y - 6, '#4ade80', 10, 92);
            this.spawnFloat(c.x, c.y - 24, `+$${cashVal}`, '#4ade80');
          }
          break;
        }
      }
    }

    // 1b. Glowing Cursed Emeralds pickup & fade animation
    updateCursedEmeralds(this.woodsEmeralds, this.survivors, dt, {
      audio: this.audio,
      spawnParticles: (x, y, col, n, spd) => this.spawnParticles(x, y, col, n, spd),
      spawnFloat: (x, y, txt, col) => this.spawnFloat(x, y, txt, col),
      onEventFeed: this.onEventFeed,
    });

    // 2. Woodland Zombies (Crawlers) — lightweight direct steering, zero A*
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (!z.alive) continue;
      if (z.hitT > 0) z.hitT = Math.max(0, z.hitT - dt);
      if (z.atkCd > 0) z.atkCd = Math.max(0, z.atkCd - dt);

      // Find nearest alive survivor in or near the Cursed Woods
      let target: Survivor | null = null;
      let bestDist = 240;
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive || s.y > 55) continue;
        const d = Math.hypot(s.x - z.x, s.y - z.y);
        if (d < bestDist) {
          bestDist = d;
          target = s;
        }
      }

      if (target) {
        const dx = target.x - z.x;
        const dy = target.y - z.y;
        const d = Math.max(0.001, Math.hypot(dx, dy));
        if (d > 24) {
          const step = z.speed * dt;
          this.nav.moveWithCollision(z, (dx / d) * step, (dy / d) * step, this.rooms, false);
          if (z.y > -14) z.y = -14;
          if (Math.abs(dx) > 1) z.facing = dx > 0 ? 1 : -1;
          z.walkPhase += dt * 7.2;
        }
        if (d <= 30 && z.atkCd <= 0) {
          z.atkCd = Config.WOODS_ZOMBIE_ATK_CD;
          target.hp -= z.dmg;
          target.hitT = 0.25;
          if (target.isPlayer) {
            this.audio.play('bang', 0.55);
            this.shake = Math.max(this.shake, 4.5);
          }
          this.spawnParticles(target.x, target.y - 6, '#ef4444', 6, 85);
          this.spawnFloat(target.x, target.y - 24, `-${z.dmg}`, '#fb7185');
          if (target.hp <= 0) {
            this.spawnFloat(target.x, target.y - 32, `${target.name} FALLEN!`, '#f43f5e');
            this.onEventFeed?.(`${target.name} fell in the Cursed Woods!`, 'danger');
            this.eliminateSurvivor(target, 'You were dragged down in the Cursed Woods.');
          }
        }
      } else {
        // Gentle idle tether back toward home crate clearing
        const hdx = z.homeX - z.x;
        const hdy = z.homeY - z.y;
        const hd = Math.hypot(hdx, hdy);
        if (hd > 14) {
          const step = z.speed * 0.48 * dt;
          this.nav.moveWithCollision(z, (hdx / hd) * step, (hdy / hd) * step, this.rooms, false);
          if (z.y > -14) z.y = -14;
          if (Math.abs(hdx) > 1) z.facing = hdx > 0 ? 1 : -1;
          z.walkPhase += dt * 4.0;
        }
      }
    }
  }

  private spawnSupplyDrop(): void {
    const spots = [
      { x: Config.CENTER_X, y: 260 },
      { x: Config.CENTER_X, y: 460 },
      { x: Config.CENTER_X, y: 820 },
      { x: 200, y: 640 },
      { x: 520, y: 640 },
    ];
    const rewards: SupplyDropRewardType[] = ['emerald', 'cash', 'upgrade'];
    const spot = spots[Math.floor(Math.random() * spots.length)] ?? spots[0];
    const rewardType = rewards[Math.floor(Math.random() * rewards.length)] ?? 'cash';

    this.supplyDropSpawnedThisPhase = true;
    this.supplyDrop = {
      active: true,
      x: spot.x,
      y: spot.y,
      timer: 15,
      rewardType,
    };
    this.spawnParticles(spot.x, spot.y, '#f59e0b', 10, 85);
    this.spawnFloat(spot.x, spot.y - 24, 'CURSED SUPPLY DROP!', '#f59e0b');
    this.onEventFeed?.('CURSED SUPPLY DROP landed in the central corridor!', 'warn');
  }

  private triggerTrapStalkerFootprint(s: Survivor): void {
    if (this.monster && this.monster.evolutions.includes('trap_stalker')) {
      this.crimsonFootprints.push({
        id: this.nextFootprintId++,
        x: s.x,
        y: s.y,
        survivorId: s.id,
        timer: 8.0,
      });
      s.trapStalkerTrailT = 4.0;
      s.trapStalkerTickT = 0.45;
    }
  }

  private updateSupplyDropAndRuinLoot(dt: number): void {
    const drop = this.supplyDrop;
    if (drop && drop.active) {
      drop.timer -= dt;
      if (drop.timer <= 0) {
        this.supplyDrop = null;
      } else {
        for (let si = 0; si < this.survivors.length; si++) {
          const s = this.survivors[si];
          if (!s.alive) continue;
          if (Math.hypot(s.x - drop.x, s.y - drop.y) <= 34) {
            this.supplyDrop = null;
            this.triggerTrapStalkerFootprint(s);
            if (s.isPlayer) {
              this.stats.cratesLooted += 1;
            }
            if (drop.rewardType === 'emerald') {
              s.emeralds += 1;
              if (s.isPlayer) this.audio.play('cash');
              this.spawnParticles(drop.x, drop.y, '#34d399', 12, 95);
              this.spawnFloat(drop.x, drop.y - 24, '+1 CURSED EMERALD!', '#34d399');
            } else if (drop.rewardType === 'upgrade') {
              const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
              let upgraded = false;
              if (rm && !rm.doorBroken && rm.doorLv < Config.DOORS.length - 1) {
                rm.doorLv = Math.min(Config.DOORS.length - 1, rm.doorLv + 2);
                const nd = Config.DOORS[rm.doorLv];
                const mult = s.isPlayer ? this.getPlayerContractModifiers().doorHpMult : 1;
                const scaledHp = Math.max(1, Math.round(nd.hp * mult));
                rm.doorMaxHp = scaledHp;
                rm.doorHp = scaledHp;
                upgraded = true;
                if (s.isPlayer) this.audio.play('build');
                this.spawnParticles(drop.x, drop.y, '#38bdf8', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, `+2 DOOR LV! (L${rm.doorLv + 1})`, '#7dd3fc');
              } else if (rm && rm.bedLv < Config.BEDS.length - 1) {
                rm.bedLv = Math.min(Config.BEDS.length - 1, rm.bedLv + 2);
                upgraded = true;
                if (s.isPlayer) this.audio.play('build');
                this.spawnParticles(drop.x, drop.y, '#38bdf8', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, `+2 BED LV! (L${rm.bedLv + 1})`, '#38bdf8');
              }
              if (!upgraded) {
                s.cash += 150;
                if (s.isPlayer) {
                  this.stats.cash += 150;
                  this.audio.play('cash');
                }
                this.spawnParticles(drop.x, drop.y, '#facc15', 12, 100);
                this.spawnFloat(drop.x, drop.y - 24, '+$150 SUPPLY DROP!', '#fde047');
              }
            } else {
              s.cash += 150;
              if (s.isPlayer) {
                this.stats.cash += 150;
                this.audio.play('cash');
              }
              this.spawnParticles(drop.x, drop.y, '#facc15', 12, 100);
              this.spawnFloat(drop.x, drop.y - 24, '+$150 SUPPLY DROP!', '#fde047');
            }
            this.onEventFeed?.(`${s.name} claimed the Cursed Supply Drop!`, 'info');
            break;
          }
        }
      }
    }

    for (let i = this.ruinLoot.length - 1; i >= 0; i--) {
      const pile = this.ruinLoot[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        if (Math.hypot(s.x - pile.x, s.y - pile.y) <= 32) {
          this.triggerTrapStalkerFootprint(s);
          const vultureMult = s.isPlayer && this.activeSurvivorPerk === 'vulture' ? 1.15 : 1;
          const gainedCash = Math.round(pile.cash * vultureMult);
          const gainedEmeralds =
            pile.emeralds > 0 ? Math.max(pile.emeralds, Math.round(pile.emeralds * vultureMult)) : 0;
          s.cash += gainedCash;
          s.emeralds += gainedEmeralds;
          if (s.isPlayer) {
            this.stats.cash += gainedCash;
            this.audio.play('cash');
          }
          this.spawnParticles(pile.x, pile.y, '#facc15', 10, 90);
          this.spawnFloat(
            pile.x,
            pile.y - 22,
            gainedEmeralds > 0 ? `+$${gainedCash} · +${gainedEmeralds} EM` : `+$${gainedCash} LOOT`,
            '#fde047',
          );
          this.ruinLoot.splice(i, 1);
          break;
        }
      }
    }

    // Mimic Crates detonation (Sabotage Arsenal)
    for (let i = this.mimicCrates.length - 1; i >= 0; i--) {
      const crate = this.mimicCrates[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive || s.id === crate.ownerId) continue;
        if (Math.hypot(s.x - crate.x, s.y - crate.y) <= 34) {
          s.stunT = 2.0;
          s.sirenT = 5.0;
          s.vx = 0;
          s.vy = 0;
          s.path = [];
          this.audio.play('bang', 0.8);
          this.shake = Math.max(this.shake, 6);
          this.shockwaves.push({
            x: crate.x,
            y: crate.y,
            r: 10,
            maxR: 92,
            col: '#f43f5e',
            a: 0.95,
          });
          this.spawnParticles(crate.x, crate.y, '#f43f5e', 16, 120);
          this.spawnFloat(crate.x, crate.y - 26, 'MIMIC TRAP! STUNNED 2s', '#f43f5e');
          this.onEventFeed?.(
            `${s.name} triggered a MIMIC CRATE! Stunned 2s & Siren Beacon active (5s)!`,
            'danger',
          );
          this.mimicCrates.splice(i, 1);
          break;
        }
      }
    }

    // Greed Fog high-value corridor packs
    for (let i = this.greedPacks.length - 1; i >= 0; i--) {
      const pack = this.greedPacks[i];
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (!s.alive) continue;
        if (Math.hypot(s.x - pack.x, s.y - pack.y) <= 32) {
          s.cash += pack.cash;
          s.emeralds += pack.emeralds;
          if (s.isPlayer) {
            this.stats.cash += pack.cash;
            this.audio.play('cash');
          }
          this.spawnParticles(pack.x, pack.y, '#fde047', 12, 95);
          this.spawnFloat(
            pack.x,
            pack.y - 24,
            `+$${pack.cash} · +${pack.emeralds} 💎`,
            '#fde047',
          );
          this.onEventFeed?.(`${s.name} looted a Greed Fog Pack!`, 'info');
          this.greedPacks.splice(i, 1);
          break;
        }
      }
    }

    // Crimson Footprints timer decay
    for (let i = this.crimsonFootprints.length - 1; i >= 0; i--) {
      this.crimsonFootprints[i].timer -= dt;
      if (this.crimsonFootprints[i].timer <= 0) {
        this.crimsonFootprints.splice(i, 1);
      }
    }
  }

  private updateRooms(dt: number): void {
    const m = this.monster;
    const bloodMoonActive = Boolean(this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0);
    const doorRustActive = Boolean(this.nightEvent?.id === 'door_rust' && this.nightEvent.timer > 0);

    for (let ri = 0; ri < this.rooms.length; ri++) {
      const rm = this.rooms[ri];
      if (rm.doorFlash > 0) rm.doorFlash = Math.max(0, rm.doorFlash - dt * 5);
      if (rm.doorRecoil > 0) rm.doorRecoil = Math.max(0, rm.doorRecoil - dt * 6.5);
      if (rm.repairCd > 0) rm.repairCd = Math.max(0, rm.repairCd - dt);
      if (rm.powerCutT > 0) rm.powerCutT = Math.max(0, rm.powerCutT - dt);

      // Active 1.2s Emergency Door Repair channel (+30% max HP + green sparks)
      if (rm.repairActiveT > 0) {
        if (rm.doorBroken) {
          rm.repairActiveT = 0;
          rm.repairHealRemaining = 0;
        } else {
          const stepDt = Math.min(dt, rm.repairActiveT);
          const healAmt =
            rm.repairActiveT <= stepDt
              ? rm.repairHealRemaining
              : (rm.repairHealRemaining / rm.repairActiveT) * stepDt;
          rm.doorHp = Math.min(rm.doorMaxHp, rm.doorHp + healAmt);
          rm.repairHealRemaining = Math.max(0, rm.repairHealRemaining - healAmt);
          rm.repairActiveT = Math.max(0, rm.repairActiveT - dt);
          rm.repairSparkT -= dt;
          if (rm.repairSparkT <= 0) {
            rm.repairSparkT = 0.12;
            this.spawnParticles(rm.door.x, rm.door.y, '#4ade80', 3, 68);
          }
        }
      }

      let nearOwner = false;
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (
          s.alive &&
          (rm.ownerId === null || rm.ownerId === s.id) &&
          Math.hypot(s.x - rm.door.x, s.y - rm.door.y) < 42
        ) {
          nearOwner = true;
          break;
        }
      }
      const targetOpen = nearOwner ? 1 : 0;
      rm.doorOpenAmt += (targetOpen - rm.doorOpenAmt) * Math.min(1, dt * 12);

      let owner: Survivor | null = null;
      if (rm.ownerId !== null) {
        for (let si = 0; si < this.survivors.length; si++) {
          const sv = this.survivors[si];
          if (sv.id === rm.ownerId && sv.alive) {
            owner = sv;
            break;
          }
        }
      }
      if (!owner) continue;

      const powerCutActive = rm.powerCutT > 0;

      for (let slotIdx = 0; slotIdx < rm.slots.length; slotIdx++) {
        const sl = rm.slots[slotIdx];
        const b = sl.building;
        if (!b) continue;
        if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 8);
        if (b.buildAnim > 0) b.buildAnim = Math.max(0, b.buildAnim - dt * 3.8);
        if (b.pulseAnim > 0) b.pulseAnim = Math.max(0, b.pulseAnim - dt * 4.5);
        if (b.muzzleT > 0) b.muzzleT = Math.max(0, b.muzzleT - dt);
        if (b.beamT > 0) b.beamT = Math.max(0, b.beamT - dt);

        const boostMult = 1 + getSlotOverclockBonus(rm, slotIdx);

        if (b.kind === 'printer') {
          if (powerCutActive) continue;
          b.printT += dt;
          if (b.printT >= 1.15) {
            b.printT = 0;
            b.pulseAnim = 1.0;
            this.spawnParticles(sl.x, sl.y - 12, boostMult > 1 ? '#fde047' : '#4ade80', 3, 38);
            if (owner.isPlayer) {
              const bloodMoonMult = bloodMoonActive ? 2 : 1;
              const incVal =
                Math.round(
                  Config.PRINTERS[b.lv].inc *
                    boostMult *
                    this.getPlayerContractModifiers().incomeMult *
                    bloodMoonMult *
                    10,
                ) / 10;
              this.spawnFloat(
                sl.x + (Math.random() - 0.5) * 10,
                sl.y - 20,
                `+$${incVal}`,
                boostMult > 1 ? '#fde047' : '#4ade80',
              );
            }
          }
        } else if (b.kind === 'overclock') {
          // Pure synergy pylon: subtle ambient pulse when boosting at least one orthogonal neighbor
          b.printT += dt;
          if (b.printT >= 1.6) {
            b.printT = 0;
            const neighbors = getOrthogonalSlotIndices(slotIdx);
            let hasTarget = false;
            for (let ni = 0; ni < neighbors.length; ni++) {
              const nb = rm.slots[neighbors[ni]]?.building;
              if (nb && nb.kind !== 'overclock') {
                hasTarget = true;
                break;
              }
            }
            if (hasTarget) {
              b.pulseAnim = 1.0;
              this.spawnParticles(sl.x, sl.y - 10, '#facc15', 2, 28);
            }
          }
        } else if (b.kind === 'drone') {
          // Repair Drone: passively sends glowing cyan beam to heal intact damaged door (50% during Door Rust)
          if (!rm.doorBroken && rm.doorHp < rm.doorMaxHp) {
            const cfg = Config.REPAIR_DRONES[b.lv];
            const rustMult = doorRustActive ? 0.5 : 1;
            const hps = cfg.hps * boostMult * rustMult;
            rm.doorHp = Math.min(rm.doorMaxHp, rm.doorHp + hps * dt);
            b.beamT = 0.22;
            b.beamTx = rm.door.x;
            b.beamTy = rm.door.y;
            b.printT += dt;
            if (b.printT >= 0.45) {
              b.printT = 0;
              b.pulseAnim = 0.7;
              this.spawnParticles(rm.door.x, rm.door.y, '#22d3ee', 2, 48);
            }
          }
        } else if (b.kind === 'frost') {
          if (b.stun > 0) {
            b.stun = Math.max(0, b.stun - dt);
            continue;
          }
          if (b.cd > 0) b.cd -= dt;
          if (m && m.hp > 0 && this.phase !== 'PREP') {
            const cfg = Config.FROST_COILS[b.lv];
            if (Math.hypot(m.x - sl.x, m.y - sl.y) <= cfg.rng && b.cd <= 0) {
              b.cd = cfg.cd / boostMult;
              b.pulseAnim = 1.0;
              b.beamT = 0.32;
              b.beamTx = m.x;
              b.beamTy = m.y - 16;

              const effectiveSlow = Math.min(
                Config.FROST_MAX_SLOW,
                cfg.slow * (1 + (boostMult - 1) * 0.4),
              );
              m.slowPct = Math.max(m.slowPct, effectiveSlow);
              m.slowT = Math.max(m.slowT, cfg.dur);

              const pulseDmg = cfg.dps * cfg.cd * boostMult;
              this.applyDamageToMonster(pulseDmg, owner.isPlayer, { particleCol: '#7dd3fc' });
              this.spawnParticles(m.x, m.y - 14, '#bae6fd', 4, 65);
              if (owner.isPlayer) this.audio.play('laser', 0.65);
            }
          }
        } else {
          // Auto Turret
          if (b.stun > 0) {
            b.stun = Math.max(0, b.stun - dt);
            continue;
          }
          if (b.cd > 0) b.cd -= dt;
          if (powerCutActive) continue;
          if (m && m.hp > 0 && this.phase !== 'PREP') {
            const cfg = Config.TURRETS[b.lv];
            if (Math.hypot(m.x - sl.x, m.y - sl.y) <= cfg.rng) {
              const targetAng = Math.atan2(m.y - sl.y, m.x - sl.x);
              let diff = targetAng - b.angle;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              b.angle += diff * Math.min(1, dt * 16);

              if (b.cd <= 0) {
                const bloodMoonFireMult = bloodMoonActive ? 1.2 : 1;
                const shotCd = cfg.cd / (boostMult * bloodMoonFireMult);
                b.cd = shotCd;
                b.recoil = 1;
                b.muzzleT = 0.11;
                const mx = sl.x + Math.cos(b.angle) * 16;
                const my = sl.y - 10 + Math.sin(b.angle) * 16;
                const turretDmgMult = owner.isPlayer
                  ? this.getPlayerContractModifiers().damageMult
                  : 1;
                this.projectiles.push({
                  x: mx,
                  y: my,
                  px: mx,
                  py: my,
                  tx: m.x,
                  ty: m.y - 14,
                  speed: cfg.laser ? 780 : 560,
                  dmg: cfg.dps * cfg.cd * turretDmgMult,
                  col: cfg.laser ? '#38bdf8' : '#facc15',
                  isPlayer: owner.isPlayer,
                  laser: cfg.laser,
                  knockback: 0,
                  source: 'turret',
                });
                this.spawnParticles(mx, my, cfg.laser ? '#7dd3fc' : '#fde047', 3, 70);
                if (owner.isPlayer) this.audio.play(cfg.laser ? 'laser' : 'turret');
              }
            }
          }
        }
      }
    }
  }

  private updateMonster(dt: number): void {
    const m = this.monster;
    if (!m || m.hp <= 0) return;

    if (m.hitT > 0) m.hitT = Math.max(0, m.hitT - dt);
    if (m.atkAnimT > 0) m.atkAnimT = Math.max(0, m.atkAnimT - dt);
    if (m.roarT > 0) m.roarT = Math.max(0, m.roarT - dt);
    if (m.atkCd > 0) m.atkCd -= dt;
    if (m.stepAudioT > 0) m.stepAudioT -= dt;
    if (m.trailT > 0) m.trailT -= dt;
    if (m.slowT > 0) {
      m.slowT = Math.max(0, m.slowT - dt);
      if (m.slowT <= 0) m.slowPct = 0;
    }
    m.facingSmooth += (m.facing - m.facingSmooth) * Math.min(1, dt * 14);
    m.lungeX *= Math.exp(-15 * dt);
    m.lungeY *= Math.exp(-15 * dt);

    for (const k of ['roar', 'frenzy', 'dash'] as const) {
      if (m.skills[k].cd > 0) m.skills[k].cd = Math.max(0, m.skills[k].cd - dt);
      if (m.skills[k].act > 0) m.skills[k].act = Math.max(0, m.skills[k].act - dt);
    }
    if (m.blackoutCd > 0) m.blackoutCd = Math.max(0, m.blackoutCd - dt);
    if (m.blackoutT > 0) m.blackoutT = Math.max(0, m.blackoutT - dt);
    if (m.phantomStepCd > 0) m.phantomStepCd = Math.max(0, m.phantomStepCd - dt);
    if (m.phantomStepT > 0) m.phantomStepT = Math.max(0, m.phantomStepT - dt);

    for (let i = m.afterimages.length - 1; i >= 0; i--) {
      m.afterimages[i].a -= dt * 3.5;
      if (m.afterimages[i].a <= 0) m.afterimages.splice(i, 1);
    }

    if (this.phase === 'PREP') {
      m.x = Config.CENTER_X;
      m.y = Config.CENTER_Y;
      m.state = 'IDLE';
      m.hunterChaseActive = false;
      // Swirling ritual energy embers (intensify during final 5s countdown!)
      const intense = this.phaseTimer <= 5.0;
      if (m.trailT <= 0) {
        m.trailT = intense ? 0.055 : 0.14;
        const ang = Math.random() * 6.283;
        const rad = Config.CIRCLE_R * (0.45 + Math.random() * 0.65);
        this.spawnParticles(
          Config.CENTER_X + Math.cos(ang) * rad,
          Config.CENTER_Y + Math.sin(ang) * rad,
          intense && Math.random() < 0.55 ? '#f43f5e' : '#c084fc',
          intense ? 2 : 1,
          intense ? 56 : 32,
        );
      }
      return;
    }

    // Passive Threat XP accumulation during NIGHT so Monster scales steadily through LV.2 / LV.3 / LV.4
    if (this.phase === 'NIGHT') {
      this.addMonsterXp(Config.MONSTER_NIGHT_PASSIVE_XP_PER_SEC * dt);

      if (m.isPlayer && this.activeMonsterRelic === 'bloodhound') {
        this.bloodhoundTimer += dt;
        if (this.bloodhoundTimer >= 20) {
          this.bloodhoundTimer -= 20;
          let richestOwner: Survivor | null = null;
          let richestRoom: Room | null = null;
          for (let ri = 0; ri < this.rooms.length; ri++) {
            const rm = this.rooms[ri];
            if (rm.ownerId === null) continue;
            let owner: Survivor | null = null;
            for (let si = 0; si < this.survivors.length; si++) {
              const sv = this.survivors[si];
              if (sv.id === rm.ownerId && sv.alive) {
                owner = sv;
                break;
              }
            }
            if (!owner) continue;
            if (!richestOwner || owner.cash > richestOwner.cash) {
              richestOwner = owner;
              richestRoom = rm;
            }
          }
          if (richestOwner && richestRoom) {
            this.spawnFloat(
              m.x,
              m.y - 38,
              `BLOODHOUND: ROOM #${richestRoom.id + 1}`,
              '#ef4444',
            );
            this.onEventFeed?.(
              `Bloodhound scent: ${richestOwner.name}'s Room #${richestRoom.id + 1} holds $${Math.floor(richestOwner.cash)}`,
              'info',
            );
          }
        }
      }

      // Night-Time Hunter Aggression: immediately detect ANY survivor outside a locked room (zero allocation loop)
      let exposedCount = 0;
      let playerExposed = false;
      for (let si = 0; si < this.survivors.length; si++) {
        const s = this.survivors[si];
        if (s.alive && !this.isSafelyInLockedRoom(s)) {
          exposedCount++;
          if (s.isPlayer) playerExposed = true;
        }
      }
      if (exposedCount > 0) {
        if (!m.hunterChaseActive) {
          m.hunterChaseActive = true;
          m.roarT = Math.max(m.roarT, 0.55);
          const prox = m.isPlayer ? 0.95 : Math.max(0.45, this.getMonsterThreatProximity());
          this.audio.play('roar', prox);
          this.shake = Math.max(this.shake, 5.5);
          this.shockwaves.push({
            x: m.x,
            y: m.y,
            r: 12,
            maxR: 130,
            col: '#e11d48',
            a: 0.9,
          });
          this.spawnFloat(m.x, m.y - 36, 'PREY SPOTTED! +35% SPD', '#fb7185');
          if (playerExposed) {
            this.onEventFeed?.('MONSTER SPOTTED YOU OUTSIDE — RUN!', 'danger');
          }
        }
      } else {
        m.hunterChaseActive = false;
      }
    } else {
      m.hunterChaseActive = false;
      this.bloodhoundTimer = 0;
    }

    // Daylight light-burn pressure
    if (this.phase === 'DAY') {
      m.hp = Math.max(1, m.hp - 3 * dt);
      if (Math.random() < 0.25) {
        this.spawnParticles(m.x + (Math.random() - 0.5) * 20, m.y - 18, '#fde047', 1, 28);
      }
    }

    // AI Monster Night Overrides: Blackout, Phantom Step, Blood Bait, Siren Pursuit, Trap Stalker
    if (this.phase === 'NIGHT') {
      if (!m.isPlayer && m.blackoutCd <= 0 && m.blackoutT <= 0) {
        let nearOccupiedDoor = false;
        for (let ri = 0; ri < this.rooms.length; ri++) {
          const rm = this.rooms[ri];
          if (
            !rm.doorBroken &&
            rm.ownerId !== null &&
            Math.hypot(rm.door.x - m.x, rm.door.y - m.y) <= 180
          ) {
            nearOccupiedDoor = true;
            break;
          }
        }
        if (m.hunterChaseActive || nearOccupiedDoor || this.phaseTimer <= Config.NIGHT_TIME - 6) {
          this.triggerMonsterBlackout();
        }
      }
      if (
        !m.isPlayer &&
        m.evolutions.includes('phantom_step') &&
        m.phantomStepCd <= 0 &&
        m.phantomStepT <= 0
      ) {
        let nearTurretedRoom = m.hitT > 0;
        if (!nearTurretedRoom) {
          for (let ri = 0; ri < this.rooms.length; ri++) {
            const rm = this.rooms[ri];
            if (rm.ownerId === null || rm.doorBroken) continue;
            if (Math.hypot(rm.door.x - m.x, rm.door.y - m.y) <= 210) {
              for (let si = 0; si < rm.slots.length; si++) {
                if (rm.slots[si].building?.kind === 'turret') {
                  nearTurretedRoom = true;
                  break;
                }
              }
            }
            if (nearTurretedRoom) break;
          }
        }
        if (nearTurretedRoom) {
          this.triggerMonsterPhantomStep();
        }
      }
      const baitSteered = steerMonsterToBaitedRoom(
        dt,
        m,
        this.rooms,
        this.survivors,
        this.bloodBait,
        this.nav,
        this.baitNavCache,
      );
      if (!baitSteered && !m.isPlayer && !m.hunterChaseActive) {
        // Pursue active Mimic Crate Siren Beacon if any survivor is revealed
        let sirenSurvivor: Survivor | null = null;
        for (let si = 0; si < this.survivors.length; si++) {
          const sv = this.survivors[si];
          if (sv.alive && sv.sirenT > 0) {
            sirenSurvivor = sv;
            break;
          }
        }
        if (sirenSurvivor) {
          const sRm = sirenSurvivor.roomId !== null ? this.rooms[sirenSurvivor.roomId] : null;
          const tx = sRm && !sRm.doorBroken && this.inOwnRoom(sirenSurvivor) ? sRm.door.outX : sirenSurvivor.x;
          const ty = sRm && !sRm.doorBroken && this.inOwnRoom(sirenSurvivor) ? sRm.door.outY : sirenSurvivor.y;
          const sdx = tx - m.x;
          const sdy = ty - m.y;
          const sd = Math.hypot(sdx, sdy);
          if (sd > 14) {
            m.vx = sdx / sd;
            m.vy = sdy / sd;
            if (Math.abs(m.vx) > 0.1) m.facing = m.vx > 0 ? 1 : -1;
          }
        }
      }
    }

    const slowMoveMult = m.slowT > 0 ? Math.max(0.45, 1 - m.slowPct) : 1;
    const hunterMult = m.hunterChaseActive ? Config.MONSTER_HUNTER_SPEED_MULT : 1;
    const phantomStepMult = m.phantomStepT > 0 ? 1.45 : 1;
    const bloodMoonMult =
      this.nightEvent?.id === 'blood_moon' && this.nightEvent.timer > 0 ? 1.15 : 1;

    const mag = Math.hypot(m.vx, m.vy);
    let trapStalkerMult = 1;
    if (
      mag > 0.05 &&
      m.evolutions.includes('trap_stalker') &&
      this.crimsonFootprints.length > 0
    ) {
      const nvx = m.vx / Math.max(1, mag);
      const nvy = m.vy / Math.max(1, mag);
      for (let fi = 0; fi < this.crimsonFootprints.length; fi++) {
        const fp = this.crimsonFootprints[fi];
        const fdx = fp.x - m.x;
        const fdy = fp.y - m.y;
        const fd = Math.hypot(fdx, fdy);
        if (fd < 24 || (fd > 0 && (fdx / fd) * nvx + (fdy / fd) * nvy > 0.35)) {
          trapStalkerMult = 1.2;
          break;
        }
      }
    }

    const spd =
      m.speed *
      trapStalkerMult *
      phantomStepMult *
      bloodMoonMult *
      hunterMult *
      (m.skills.frenzy.act > 0 ? 1.25 : 1) *
      (m.skills.dash.act > 0 ? 2.1 : 1) *
      slowMoveMult;
    const prevX = m.x;
    const prevY = m.y;
    if (mag > 0.05) {
      this.nav.moveWithCollision(
        m,
        (m.vx / Math.max(1, mag)) * spd * dt,
        (m.vy / Math.max(1, mag)) * spd * dt,
        this.rooms,
        true,
      );
      if (
        (m.skills.dash.act > 0 || m.phantomStepT > 0 || m.hunterChaseActive) &&
        Math.random() < (m.skills.dash.act > 0 || m.phantomStepT > 0 ? 0.6 : 0.22)
      ) {
        m.afterimages.push({
          x: m.x,
          y: m.y,
          facing: m.facing,
          a: m.skills.dash.act > 0 || m.phantomStepT > 0 ? 0.65 : 0.42,
        });
      }
    }

    // Anti-Stuck Watchdog for Monster
    if (mag > 0.1) {
      m.stuckTimer += dt;
      if (m.stuckTimer >= 0.4) {
        if (Math.hypot(m.x - m.lastCheckX, m.y - m.lastCheckY) < 4 && m.y >= 0) {
          const t = this.nav.toTile(m.x, m.y);
          const ctr = this.nav.tileCenter(t.c, t.r);
          m.x += (ctr.x - m.x) * 0.45;
          m.y += (ctr.y - m.y) * 0.45;
        }
        m.lastCheckX = m.x;
        m.lastCheckY = m.y;
        m.stuckTimer = 0;
      }
    } else {
      m.stuckTimer = 0;
      m.lastCheckX = m.x;
      m.lastCheckY = m.y;
    }

    const distMoved = Math.hypot(m.x - prevX, m.y - prevY);
    const speedNow = distMoved / Math.max(0.001, dt);
    if (m.roarT > 0) m.state = 'ROAR';
    else if (m.skills.dash.act > 0 || m.phantomStepT > 0) m.state = 'DASH';
    else if (m.atkAnimT > 0) m.state = 'ATTACK';
    else if (m.hitT > 0) m.state = 'HURT';
    else if (speedNow >= 3) {
      m.state = 'WALK';
      m.walkPhase += Math.max(dt * 7.5, distMoved * 0.07);
      if (m.trailT <= 0) {
        m.trailT = m.skills.frenzy.act > 0 ? 0.06 : 0.11;
        this.spawnParticles(
          m.x + (Math.random() - 0.5) * 14,
          m.y + 4,
          m.skills.frenzy.act > 0 ? '#fb7185' : '#4c1d95',
          1,
          24,
        );
      }
      if (m.stepAudioT <= 0) {
        m.stepAudioT = m.skills.frenzy.act > 0 ? 0.28 : 0.42;
        const stepVol = m.isPlayer ? 0.85 : Math.max(0.18, this.getMonsterThreatProximity());
        if (m.isPlayer || stepVol > 0.2) {
          this.audio.play('monsterStep', stepVol);
        }
      }
    } else m.state = 'IDLE';

    // Center summoning circle HP regen
    if (
      Math.hypot(m.x - Config.CENTER_X, m.y - Config.CENTER_Y) <= Config.CIRCLE_R + 12 &&
      m.hp < m.maxHp
    ) {
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.065 * dt);
      if (Math.random() < 0.25) this.spawnParticles(m.x, m.y - 6, '#c084fc', 1, 32);
    }

    this.monsterTryAttack(false);
  }

  private updateProjectiles(dt: number): void {
    const m = this.monster;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.px = p.x;
      p.py = p.y;
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (d <= step + 10) {
        let kbX = 0;
        let kbY = 0;
        if (p.knockback > 0) {
          const kdx = p.tx - p.px;
          const kdy = p.ty - p.py;
          const kd = Math.max(1, Math.hypot(kdx, kdy));
          kbX = (kdx / kd) * p.knockback;
          kbY = (kdy / kd) * p.knockback;
        }
        if (p.targetZombieId !== undefined) {
          let z: WoodlandZombie | null = null;
          for (let zi = 0; zi < this.zombies.length; zi++) {
            if (this.zombies[zi].id === p.targetZombieId && this.zombies[zi].alive) {
              z = this.zombies[zi];
              break;
            }
          }
          if (z) {
            this.applyDamageToZombie(z, p.dmg, p.shooterId, kbX, kbY);
          }
        } else if (m && m.hp > 0) {
          if (p.source === 'turret' && m.phantomStepT > 0) {
            this.spawnParticles(m.x, m.y - 12, '#c084fc', 3, 60);
            this.spawnFloat(m.x, m.y - 32, 'PHASED!', '#c084fc');
          } else {
            this.applyDamageToMonster(p.dmg, p.isPlayer, {
              knockbackX: kbX,
              knockbackY: kbY,
              particleCol: p.col,
            });
          }
        }
        this.projectiles.splice(i, 1);
      } else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
      }
    }
  }

  private spawnParticles(x: number, y: number, col: string, n: number, spd: number): void {
    for (let i = 0; i < n; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const a = Math.random() * 6.283;
      const s = (0.3 + Math.random() * 0.7) * spd;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s - 16;
      p.life = 0.35 + Math.random() * 0.3;
      p.max = 0.65;
      p.col = col;
      p.sz = 2.5 + Math.random() * 2.5;
    }
  }

  private spawnFloat(x: number, y: number, txt: string, col: string): void {
    if (this.floats.length >= Config.MAX_FLOATING_TEXTS) {
      this.floats.shift();
    }
    this.floats.push({ x, y, txt, col, life: 1.0, max: 1.0 });
  }

  private updateFX(dt: number): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) p.active = false;
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.y -= 30 * dt;
      f.life -= dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.r += (w.maxR - w.r) * 7 * dt + 65 * dt;
      w.a -= 1.8 * dt;
      if (w.a <= 0) this.shockwaves.splice(i, 1);
    }
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      this.slashArcs[i].life -= dt;
      if (this.slashArcs[i].life <= 0) this.slashArcs.splice(i, 1);
    }
  }

  private endMatch(winner: 'survivors' | 'monster', sub: string): void {
    if (this.mode === 'ENDED') return;
    this.mode = 'ENDED';
    this.audio.setPhaseAtmosphere(this.phase, false);
    const won =
      (winner === 'survivors' && this.playerRole === 'survivor') ||
      (winner === 'monster' && this.playerRole === 'monster');
    this.audio.play(won ? 'win' : 'lose');
    const survivalSec = Math.floor(this.stats.time);
    const finalStats = {
      ...this.stats,
      dmg: Math.round(this.stats.dmg),
      survivalSec,
    };
    const payload: MatchEndResult & {
      cratesLooted: number;
      bloodBaitsUsed: number;
      doorsBreached: number;
      kills: number;
      survivalSec: number;
      bountyActive: boolean;
    } = {
      won,
      winner,
      sub,
      stats: finalStats,
      role: this.playerRole,
      cratesLooted: finalStats.cratesLooted,
      bloodBaitsUsed: finalStats.bloodBaitsUsed,
      doorsBreached: finalStats.doorsBreached,
      kills: finalStats.kills,
      survivalSec,
      bountyActive: finalStats.bountyActive,
    };
    this.onEnd?.(payload);
  }
}
