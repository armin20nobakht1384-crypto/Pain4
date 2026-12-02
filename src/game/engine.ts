import {
  createEmptyBloodBaitState,
  executeBlackMarketCommand,
  getBlackMarketDrawerViewModel,
  getRoomBlackMarketPos,
  launchBloodBaitOrb,
  spawnCursedEmeralds,
  steerMonsterToBaitedRoom,
  updateBloodBaitSystem,
  updateCursedEmeralds,
  type BaitNavCache,
} from './blackMarket';
import { Config } from './config';
import { GridNav } from './nav';
import type {
  AudioPort,
  BannerTone,
  BloodBaitOrb,
  BloodBaitState,
  BuildingKind,
  DrawerActionItem,
  DrawerTarget,
  DrawerViewModel,
  EventFeedTone,
  FloatingText,
  FloorStyle,
  GameCommand,
  GameMode,
  GamePhase,
  HudSnapshot,
  LootCrate,
  MatchEndResult,
  MatchStats,
  Monster,
  NightfallAlert,
  Particle,
  Projectile,
  Role,
  Room,
  RosterEntry,
  Shockwave,
  SlashArc,
  Survivor,
  WoodlandZombie,
  WoodsEmerald,
  WoodsTree,
  WorldView,
} from './types';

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
  projectiles: Projectile[] = [];
  bloodBaitOrbs: BloodBaitOrb[] = [];
  bloodBait: BloodBaitState = createEmptyBloodBaitState();
  private baitNavCache: BaitNavCache = { path: [], repathT: 0, roomId: null };
  readonly particlePool: Particle[];
  private particleCursor = 0;
  floats: FloatingText[] = [];
  shockwaves: Shockwave[] = [];
  slashArcs: SlashArc[] = [];
  stats: MatchStats = { cash: 0, dmg: 0, time: 0, kills: 0 };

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
    this.stats = { cash: 0, dmg: 0, time: 0, kills: 0 };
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

  getIncomeRate(s: Survivor): number {
    if (s.roomId === null) return 0;
    const r = this.rooms[s.roomId];
    let tot = s.isSleeping ? Config.BEDS[r.bedLv].inc : 0;
    for (let i = 0; i < r.slots.length; i++) {
      const sl = r.slots[i];
      if (sl.building && sl.building.kind === 'printer') {
        const boost = 1 + getSlotOverclockBonus(r, i);
        tot += Config.PRINTERS[sl.building.lv].inc * boost;
      }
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
    return launchBloodBaitOrb(survivor, room, targetRoomId, this.getBlackMarketHooks());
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
        items.push({
          id: 'upgrade-door',
          title: 'Upgrade Door',
          subtitle: `HP: ${nd.hp}`,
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

    return {
      mode: this.mode,
      phase: this.phase,
      phaseTimer: Math.max(0, Math.ceil(this.phaseTimer)),
      matchTimer: Math.max(0, Math.ceil(this.matchTimer)),
      playerRole: this.playerRole,
      monsterLv: mn ? mn.lv + 1 : 1,
      monsterHp: mn ? Math.ceil(mn.hp) : 0,
      monsterMaxHp: mn ? mn.maxHp : Config.MONSTERS[0].hp,
      aliveSurvivors: this.survivors.filter((s) => s.alive).length,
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
              skills: {
                roar: { cd: Math.ceil(mn.skills.roar.cd), act: mn.skills.roar.act },
                frenzy: { cd: Math.ceil(mn.skills.frenzy.cd), act: mn.skills.frenzy.act },
                dash: { cd: Math.ceil(mn.skills.dash.cd), act: mn.skills.dash.act },
              },
            }
          : null,
      drawer: this.getDrawerViewModel(activeDrawerTarget),
      mutationToast: null,
    };
  }

  private survivorCmd(s: Survivor, cmd: GameCommand): void {
    const r = s.roomId !== null ? this.rooms[s.roomId] : null;
    if (executeBlackMarketCommand(cmd, s, r, this.getBlackMarketHooks())) {
      return;
    }
    switch (cmd.type) {
      case 'moveVec': {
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
            r.doorMaxHp = nd.hp;
            r.doorHp = nd.hp;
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

        r.repairCd = Config.EMERGENCY_REPAIR_CD;
        r.repairActiveT = Config.EMERGENCY_REPAIR_DUR;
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
    if (!s.alive || s.gunLv <= 0 || s.shootCd > 0) {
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

    const totalDmg = Config.GUNS[s.gunLv]?.dmg ?? Config.GUNS[1].dmg;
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

    // 1. Check vulnerable survivors in melee range
    for (const s of this.survivors) {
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
          s.alive = false;
          s.state = 'DEAD';
          this.stats.kills++;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
          this.spawnFloat(s.x, s.y - 32, `${s.name} ELIMINATED!`, '#f43f5e');
          this.onEventFeed?.(`${s.name} was eliminated!`, 'danger');
          if (s.isPlayer) this.endMatch('monster', 'You were caught by the nightmare.');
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
      for (const rm of this.rooms) {
        if (rm.doorBroken || rm.ownerId === null) continue;
        if (baitDoorFilter !== null && rm.id !== baitDoorFilter) continue;
        if (Math.hypot(rm.door.x - m.x, rm.door.y - m.y) <= 66) {
          m.atkCd = cd;
          m.atkAnimT = 0.28;
          m.facing = rm.door.x >= m.x ? 1 : -1;
          const dDist = Math.max(1, Math.hypot(rm.door.x - m.x, rm.door.y - m.y));
          m.lungeX = ((rm.door.x - m.x) / dDist) * 18;
          m.lungeY = ((rm.door.y - m.y) / dDist) * 18;

          rm.doorHp = Math.max(0, rm.doorHp - dmg);
          rm.doorFlash = 1;
          rm.doorRecoil = 1;

          const pSurv = this.getPlayerSurvivor();
          const owner = this.survivors.find((s) => s.id === rm.ownerId);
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
            this.shakeDirX = (kdx / kd) * 9;
            this.shakeDirY = (kdy / kd) * 9;
            this.doorThreatFlash = 1.0;
          }

          this.shake = Math.max(
            this.shake,
            isPlayerRoom || m.isPlayer ? 7.5 : distToPlayer < 360 ? 3.5 : 0,
          );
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
          this.spawnFloat(rm.door.x, rm.door.y - 24, `-${dmg}`, '#fda4af');
          this.addMonsterXp(Config.MONSTER_DOOR_XP);
          if (m.isPlayer) this.stats.dmg += dmg;

          if (rm.doorHp <= 0) {
            rm.doorBroken = true;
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
      if (this.phase === 'PREP') {
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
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
        this.dayWarnSent = false;
        this.extractionWarnSent = false;
        for (const s of this.survivors) {
          s.enteredWoodsThisPhase = false;
          s.closeCallClaimed = false;
        }
        this.spawnWoodsWave();
        this.audio.setPhaseAtmosphere('DAY', true);
        this.audio.play('day');
        this.onBanner?.('DAWN — LOOT THE WOODS!', 'day');
      } else {
        this.phase = 'NIGHT';
        this.phaseTimer = Config.NIGHT_TIME;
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

    // Smooth proximity threat & dynamic NIGHT heartbeat audio
    const prox = this.phase === 'NIGHT' ? this.getMonsterThreatProximity() : 0;
    const targetDanger = Math.max(prox, this.doorThreatFlash);
    this.dangerIntensity += (targetDanger - this.dangerIntensity) * Math.min(1, dt * 6);
    this.audio.updateProximity(dt, prox, this.phase === 'NIGHT', true);

    this.updateSurvivors(dt);
    this.updateWoods(dt);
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
    } else if (this.survivors.length > 0 && !this.survivors.some((s) => s.alive)) {
      this.endMatch('monster', 'All survivors were eliminated.');
    }
  }

  private updateSurvivors(dt: number): void {
    const m = this.monster;
    for (const s of this.survivors) {
      if (!s.alive) continue;
      if (s.hitT > 0) s.hitT = Math.max(0, s.hitT - dt);
      if (s.fireT > 0) s.fireT = Math.max(0, s.fireT - dt);
      if (s.shootCd > 0) s.shootCd -= dt;
      if (s.bloodBaitCd > 0) s.bloodBaitCd = Math.max(0, s.bloodBaitCd - dt);
      if (s.stepAudioT > 0) s.stepAudioT -= dt;

      const prevX = s.x;
      const prevY = s.y;
      let wantsMove = false;

      const moveSpeed = s.y < 0 ? s.speed * Config.WOODS_SPEED_MULT : s.speed;

      if (s.path.length > 0) {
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
              rr.ownerId = s.id;
              s.roomId = rr.id;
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
            rm.ownerId = s.id;
            s.roomId = rm.id;
            break;
          }
        }
      }

      // Strict Animation State Machine + Procedural Movement Juice
      const distMoved = Math.hypot(s.x - prevX, s.y - prevY);
      const speedNow = distMoved / Math.max(0.001, dt);
      s.facingSmooth += (s.facing - s.facingSmooth) * Math.min(1, dt * 16);
      const targetSpeedNorm = Math.min(1, speedNow / Math.max(1, s.speed));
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
          const bedInc = Config.BEDS[this.rooms[s.roomId].bedLv].inc;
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
        if (Math.hypot(s.x - c.x, s.y - c.y) <= 34) {
          c.opened = true;
          c.openAnim = 1.0;
          if (s.isPlayer) this.audio.play('cash');

          if (c.kind === 'free_door') {
            const rm = s.roomId !== null ? this.rooms[s.roomId] : null;
            const nd = rm ? Config.DOORS[rm.doorLv + 1] : undefined;
            if (rm && nd && !rm.doorBroken) {
              rm.doorLv++;
              rm.doorMaxHp = nd.hp;
              rm.doorHp = nd.hp;
              s.carriedLoot += c.value;
              this.spawnParticles(c.x, c.y - 6, '#38bdf8', 12, 105);
              this.spawnFloat(c.x, c.y - 24, '+1 FREE DOOR UPGRADE!', '#7dd3fc');
              if (s.isPlayer) {
                this.onEventFeed?.(`Looted +1 FREE DOOR UPGRADE (LV.${rm.doorLv + 1})!`, 'info');
              }
            } else {
              s.cash += c.value;
              s.carriedLoot += c.value;
              if (s.isPlayer) this.stats.cash += c.value;
              this.spawnParticles(c.x, c.y - 6, '#facc15', 12, 100);
              this.spawnFloat(c.x, c.y - 24, `+$${c.value} STASH!`, '#fde047');
            }
          } else if (c.kind === 'gold_stash') {
            s.cash += c.value;
            s.carriedLoot += c.value;
            if (s.isPlayer) {
              this.stats.cash += c.value;
              this.onEventFeed?.(`Looted +$${c.value} GOLD STASH!`, 'info');
            }
            this.spawnParticles(c.x, c.y - 6, '#facc15', 14, 110);
            this.spawnFloat(c.x, c.y - 24, `+$${c.value} GOLD STASH!`, '#fde047');
          } else {
            s.cash += c.value;
            s.carriedLoot += c.value;
            if (s.isPlayer) this.stats.cash += c.value;
            this.spawnParticles(c.x, c.y - 6, '#4ade80', 10, 92);
            this.spawnFloat(c.x, c.y - 24, `+$${c.value}`, '#4ade80');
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
            target.alive = false;
            target.state = 'DEAD';
            this.spawnFloat(target.x, target.y - 32, `${target.name} FALLEN!`, '#f43f5e');
            this.onEventFeed?.(`${target.name} fell in the Cursed Woods!`, 'danger');
            if (target.isPlayer) {
              this.endMatch('monster', 'You were dragged down in the Cursed Woods.');
            }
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

  private updateRooms(dt: number): void {
    const m = this.monster;
    for (const rm of this.rooms) {
      if (rm.doorFlash > 0) rm.doorFlash = Math.max(0, rm.doorFlash - dt * 5);
      if (rm.doorRecoil > 0) rm.doorRecoil = Math.max(0, rm.doorRecoil - dt * 6.5);
      if (rm.repairCd > 0) rm.repairCd = Math.max(0, rm.repairCd - dt);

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
      for (const s of this.survivors) {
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

      const owner = this.survivors.find((s) => s.id === rm.ownerId && s.alive);
      if (!owner) continue;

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
          b.printT += dt;
          if (b.printT >= 1.15) {
            b.printT = 0;
            b.pulseAnim = 1.0;
            this.spawnParticles(sl.x, sl.y - 12, boostMult > 1 ? '#fde047' : '#4ade80', 3, 38);
            if (owner.isPlayer) {
              const incVal = Math.round(Config.PRINTERS[b.lv].inc * boostMult * 10) / 10;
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
            const hasTarget = getOrthogonalSlotIndices(slotIdx).some((ni) => {
              const nb = rm.slots[ni]?.building;
              return nb && nb.kind !== 'overclock';
            });
            if (hasTarget) {
              b.pulseAnim = 1.0;
              this.spawnParticles(sl.x, sl.y - 10, '#facc15', 2, 28);
            }
          }
        } else if (b.kind === 'drone') {
          // Repair Drone: passively sends glowing cyan beam to heal intact damaged door
          if (!rm.doorBroken && rm.doorHp < rm.doorMaxHp) {
            const cfg = Config.REPAIR_DRONES[b.lv];
            const hps = cfg.hps * boostMult;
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
          if (m && m.hp > 0 && this.phase !== 'PREP') {
            const cfg = Config.TURRETS[b.lv];
            if (Math.hypot(m.x - sl.x, m.y - sl.y) <= cfg.rng) {
              const targetAng = Math.atan2(m.y - sl.y, m.x - sl.x);
              let diff = targetAng - b.angle;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              b.angle += diff * Math.min(1, dt * 16);

              if (b.cd <= 0) {
                const shotCd = cfg.cd / boostMult;
                b.cd = shotCd;
                b.recoil = 1;
                b.muzzleT = 0.11;
                const mx = sl.x + Math.cos(b.angle) * 16;
                const my = sl.y - 10 + Math.sin(b.angle) * 16;
                this.projectiles.push({
                  x: mx,
                  y: my,
                  px: mx,
                  py: my,
                  tx: m.x,
                  ty: m.y - 14,
                  speed: cfg.laser ? 780 : 560,
                  dmg: cfg.dps * cfg.cd,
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

      // Night-Time Hunter Aggression: immediately detect ANY survivor outside a locked room (hallways / Cursed Woods)
      const exposed = this.survivors.filter((s) => s.alive && !this.isSafelyInLockedRoom(s));
      if (exposed.length > 0) {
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
          if (exposed.some((s) => s.isPlayer)) {
            this.onEventFeed?.('MONSTER SPOTTED YOU OUTSIDE — RUN!', 'danger');
          }
        }
      } else {
        m.hunterChaseActive = false;
      }
    } else {
      m.hunterChaseActive = false;
    }

    // Daylight light-burn pressure
    if (this.phase === 'DAY') {
      m.hp = Math.max(1, m.hp - 3 * dt);
      if (Math.random() < 0.25) {
        this.spawnParticles(m.x + (Math.random() - 0.5) * 20, m.y - 18, '#fde047', 1, 28);
      }
    }

    // Relentless Blood Bait AI override during NIGHT (yields if an exposed survivor is in the open)
    if (this.phase === 'NIGHT') {
      steerMonsterToBaitedRoom(
        dt,
        m,
        this.rooms,
        this.survivors,
        this.bloodBait,
        this.nav,
        this.baitNavCache,
      );
    }

    const slowMoveMult = m.slowT > 0 ? Math.max(0.45, 1 - m.slowPct) : 1;
    const hunterMult = m.hunterChaseActive ? Config.MONSTER_HUNTER_SPEED_MULT : 1;
    const spd =
      m.speed *
      hunterMult *
      (m.skills.frenzy.act > 0 ? 1.25 : 1) *
      (m.skills.dash.act > 0 ? 2.1 : 1) *
      slowMoveMult;
    const prevX = m.x;
    const prevY = m.y;
    const mag = Math.hypot(m.vx, m.vy);
    if (mag > 0.05) {
      this.nav.moveWithCollision(
        m,
        (m.vx / Math.max(1, mag)) * spd * dt,
        (m.vy / Math.max(1, mag)) * spd * dt,
        this.rooms,
        true,
      );
      if ((m.skills.dash.act > 0 || m.hunterChaseActive) && Math.random() < (m.skills.dash.act > 0 ? 0.6 : 0.22)) {
        m.afterimages.push({ x: m.x, y: m.y, facing: m.facing, a: m.skills.dash.act > 0 ? 0.65 : 0.42 });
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
    else if (m.skills.dash.act > 0) m.state = 'DASH';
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
          const z = this.zombies.find((item) => item.id === p.targetZombieId && item.alive);
          if (z) {
            this.applyDamageToZombie(z, p.dmg, p.shooterId, kbX, kbY);
          }
        } else if (m && m.hp > 0) {
          this.applyDamageToMonster(p.dmg, p.isPlayer, {
            knockbackX: kbX,
            knockbackY: kbY,
            particleCol: p.col,
          });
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
    this.onEnd?.({
      won,
      winner,
      sub,
      stats: { ...this.stats, dmg: Math.round(this.stats.dmg) },
      role: this.playerRole,
    });
  }
}
