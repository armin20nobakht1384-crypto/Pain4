export type Role = 'survivor' | 'monster';
export type GameMode = 'TITLE' | 'MATCHMAKING' | 'PLAYING' | 'PAUSED' | 'ENDED';
export type GamePhase = 'PREP' | 'NIGHT' | 'DAY';
export type BannerTone = 'prep' | 'night' | 'day' | '';
export type EventFeedTone = 'danger' | 'warn' | 'info';
export type FloorStyle = 'wood' | 'checker' | 'terra' | 'rug';
export type BuildingKind = 'printer' | 'turret' | 'frost' | 'drone' | 'overclock';
export type SurvivorAnimState = 'IDLE' | 'WALK' | 'SLEEP' | 'AIM' | 'SHOOT' | 'HURT' | 'DEAD';
export type MonsterAnimState = 'IDLE' | 'WALK' | 'ATTACK' | 'ROAR' | 'DASH' | 'HURT';
export type MonsterSkillKey = 'roar' | 'frenzy' | 'dash';
export type BlackMarketAction = 'sellEmerald';
export type MutationTrait = 'inferno' | 'cryo' | 'volt' | 'siphon' | 'exec';

export type SoundEffect =
  | 'step'
  | 'monsterStep'
  | 'cash'
  | 'build'
  | 'bang'
  | 'breach'
  | 'turret'
  | 'laser'
  | 'shotgun'
  | 'roar'
  | 'night'
  | 'day'
  | 'click'
  | 'win'
  | 'lose';

export interface AudioPort {
  play(type: SoundEffect, intensity?: number): void;
  unlock(): void;
  toggleMute(): boolean;
  isMuted(): boolean;
  setPhaseAtmosphere(phase: GamePhase, active: boolean): void;
  updateProximity(dt: number, proximity01: number, isNight: boolean, active: boolean): void;
  setPaused(paused: boolean): void;
}

export interface NightfallAlert {
  title: string;
  subtitle: string;
  timer: number;
  duration: number;
  flash: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface TileCoord {
  c: number;
  r: number;
}

export interface RosterEntry {
  id: string;
  role: Role;
  isPlayer: boolean;
  name: string;
}

export interface Building {
  kind: BuildingKind;
  lv: number;
  cd: number;
  stun: number;
  angle: number;
  printT: number;
  recoil: number;
  buildAnim: number;
  pulseAnim: number;
  muzzleT: number;
  beamT: number;
  beamTx: number;
  beamTy: number;
  mutation?: MutationTrait | null;
  voltHits?: number;
}

export interface RoomSlot {
  x: number;
  y: number;
  building: Building | null;
}

export interface Room {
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
  x: number;
  y: number;
  w: number;
  h: number;
  bed: Vec2;
  door: {
    x: number;
    y: number;
    outX: number;
    outY: number;
  };
  ownerId: string | null;
  bedLv: number;
  doorLv: number;
  doorHp: number;
  doorMaxHp: number;
  doorBroken: boolean;
  doorFlash: number;
  doorRecoil: number;
  doorOpenAmt: number;
  repairCd: number;
  repairActiveT: number;
  repairHealRemaining: number;
  repairSparkT: number;
  blackMarketRepaired: boolean;
  blackMarketPos: Vec2;
  slots: RoomSlot[];
}

export interface Survivor {
  id: string;
  name: string;
  isPlayer: boolean;
  color: string;
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  speed: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  cash: number;
  emeralds: number;
  bloodBaitUses: number;
  bloodBaitCd: number;
  incAcc: number;
  roomId: number | null;
  isSleeping: boolean;
  isHunting: boolean;
  state: SurvivorAnimState;
  gunLv: number;
  shootCd: number;
  fireT: number;
  hitT: number;
  facing: 1 | -1;
  facingSmooth: number;
  aimAngle: number;
  walkPhase: number;
  speedNorm: number;
  dustT: number;
  incomePopAcc: number;
  incomePopT: number;
  path: Vec2[];
  claimRoomId: number | null;
  stepAudioT: number;
  lastCheckX: number;
  lastCheckY: number;
  stuckTimer: number;
  carriedLoot: number;
  enteredWoodsThisPhase: boolean;
  closeCallClaimed: boolean;
}

export interface WoodsTree {
  id: number;
  x: number;
  y: number;
  r: number;
  canopyR: number;
  variant: number;
}

export type LootCrateKind = 'cash' | 'gold_stash' | 'free_door';

export interface LootCrate {
  id: number;
  x: number;
  y: number;
  kind: LootCrateKind;
  value: number;
  opened: boolean;
  openAnim: number;
  pulseSeed: number;
}

export interface WoodsEmerald {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  collectAnim: number;
  pulseSeed: number;
}

export interface WoodlandZombie {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  atkCd: number;
  hitT: number;
  facing: 1 | -1;
  walkPhase: number;
  homeX: number;
  homeY: number;
  alive: boolean;
}

export interface MonsterAfterimage {
  x: number;
  y: number;
  facing: 1 | -1;
  a: number;
}

export interface Monster {
  id: string;
  name: string;
  isPlayer: boolean;
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  lv: number;
  xp: number;
  hp: number;
  maxHp: number;
  dmg: number;
  speed: number;
  state: MonsterAnimState;
  atkCd: number;
  atkAnimT: number;
  roarT: number;
  hitT: number;
  facing: 1 | -1;
  facingSmooth: number;
  lungeX: number;
  lungeY: number;
  walkPhase: number;
  stepAudioT: number;
  trailT: number;
  slowT: number;
  slowPct: number;
  burnT: number;
  burnDps: number;
  burnFromPlayer: boolean;
  burnFxT: number;
  stunT: number;
  voltFxT: number;
  hunterChaseActive: boolean;
  skills: {
    roar: { cd: number; act: number };
    frenzy: { cd: number; act: number };
    dash: { cd: number; act: number };
  };
  afterimages: MonsterAfterimage[];
  lastCheckX: number;
  lastCheckY: number;
  stuckTimer: number;
}

export interface Projectile {
  x: number;
  y: number;
  px: number;
  py: number;
  tx: number;
  ty: number;
  speed: number;
  dmg: number;
  col: string;
  isPlayer: boolean;
  laser: boolean;
  knockback: number;
  source: 'turret' | 'shotgun' | 'trap';
  targetZombieId?: number;
  shooterId?: string;
  mutation?: MutationTrait | null;
  sourceRoomId?: number;
  sourceSlotIdx?: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  col: string;
  sz: number;
}

export interface FloatingText {
  x: number;
  y: number;
  txt: string;
  col: string;
  life: number;
  max: number;
}

export interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  col: string;
  a: number;
}

export interface SlashArc {
  x: number;
  y: number;
  ang: number;
  life: number;
  maxLife: number;
}

export interface BloodBaitOrb {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  t: number;
  duration: number;
  targetRoomId: number;
  targetName: string;
  casterId: string;
}

export interface BloodBaitState {
  roomId: number | null;
  timer: number;
  duration: number;
  targetName: string;
}

export interface MutationToast {
  text: string;
  trait: MutationTrait;
  timer: number;
  duration: number;
}

export interface MatchStats {
  cash: number;
  dmg: number;
  time: number;
  kills: number;
  nightsSurvived?: number;
  zombiesKilled?: number;
}

export interface MatchEndResult {
  won: boolean;
  winner: 'survivors' | 'monster';
  sub: string;
  stats: MatchStats;
  role: Role;
}

export type GameCommand =
  | { type: 'moveVec'; dx: number; dy: number }
  | { type: 'walkToRoom'; roomId: number }
  | { type: 'buyOrUpgrade'; target: 'bed' | 'door' | 'repair' | 'gun' }
  | { type: 'buyOrUpgrade'; target: 'buildSlot'; slotIdx: number; kind: BuildingKind }
  | { type: 'buyOrUpgrade'; target: 'upgradeSlot'; slotIdx: number }
  | { type: 'sellSlot'; slotIdx: number }
  | { type: 'repairBlackMarket' }
  | { type: 'blackMarketTrade'; action: BlackMarketAction }
  | { type: 'throwBloodBait'; targetRoomId: number }
  | { type: 'mutateStructure'; slotIdx: number }
  | { type: 'toggleHunt' }
  | { type: 'emergencyRepair' }
  | { type: 'fireShotgun' }
  | { type: 'attack' }
  | { type: 'hiss' }
  | { type: 'useSkill'; skill: MonsterSkillKey };

export type CommandDispatcher = (actorId: string, cmd: GameCommand) => void;

/**
 * Read-only world view exposed to decoupled actor controllers (BotController or future NetworkController).
 * Changes inside bots.ts can never corrupt or mutate core engine internals directly.
 */
export interface WorldView {
  readonly mode: GameMode;
  readonly phase: GamePhase;
  readonly phaseTimer: number;
  readonly matchTimer: number;
  readonly rooms: readonly Room[];
  readonly survivors: readonly Survivor[];
  readonly monster: Monster | null;
  readonly woodsTrees: readonly WoodsTree[];
  readonly lootCrates: readonly LootCrate[];
  readonly woodsEmeralds: readonly WoodsEmerald[];
  readonly zombies: readonly WoodlandZombie[];
}

export interface IActorController {
  reset(): void;
  update(dt: number, world: WorldView, dispatch: CommandDispatcher): void;
}

export type DrawerTarget =
  | { type: 'bed' }
  | { type: 'door' }
  | { type: 'blackMarket' }
  | { type: 'slot'; idx: number };

export interface DrawerActionItem {
  id: string;
  title: string;
  subtitle: string;
  costLabel: string;
  enabled: boolean;
  command: GameCommand | null;
  icon?: BuildingKind | 'sell' | 'upgrade' | 'market' | 'emerald';
  tone?: 'default' | 'sell' | 'emerald';
  previewKind?: BuildingKind;
}

export interface BlackMarketRivalTarget {
  roomId: number;
  ownerName: string;
  doorLv: number;
  doorBroken: boolean;
  isBaited: boolean;
}

export interface BlackMarketMutateOption {
  slotIdx: number;
  kind: BuildingKind;
  name: string;
  lv: number;
  mutation: MutationTrait | null;
}

export interface BlackMarketDrawerData {
  emeralds: number;
  cash: number;
  sellCash: number;
  baitCost: number;
  baitCd: number;
  baitActiveRoomId: number | null;
  baitActiveTimer: number;
  rivals: BlackMarketRivalTarget[];
  structures: BlackMarketMutateOption[];
}

export interface DrawerViewModel {
  title: string;
  badge?: string;
  layout?: 'build5' | 'actions' | 'blackMarket';
  items: DrawerActionItem[];
  blackMarket?: BlackMarketDrawerData;
}

export interface SurvivorHudData {
  cash: number;
  emeralds: number;
  incomeRate: number;
  roomId: number | null;
  inOwnRoom: boolean;
  doorLv: number;
  doorCost: number | null;
  doorHp: number;
  doorMaxHp: number;
  doorBroken: boolean;
  repairCd: number;
  repairActive: boolean;
  bedLv: number;
  bedCost: number | null;
  gunLv: number;
  gunCost: number | null;
  shotgunCd: number;
  monsterNearDoor: boolean;
  isHunting: boolean;
  alive: boolean;
  inWoods: boolean;
  carriedLoot: number;
  zombieInRange: boolean;
  extractionPanic: boolean;
  extractionSeconds: number;
}

export interface MonsterHudData {
  lv: number;
  xp: number;
  nextXp: number;
  isMaxLv: boolean;
  skills: {
    roar: { cd: number; act: number };
    frenzy: { cd: number; act: number };
    dash: { cd: number; act: number };
  };
}

export interface HudSnapshot {
  mode: GameMode;
  phase: GamePhase;
  phaseTimer: number;
  matchTimer: number;
  playerRole: Role;
  monsterLv: number;
  monsterHp: number;
  monsterMaxHp: number;
  aliveSurvivors: number;
  totalSurvivors: number;
  survivor: SurvivorHudData | null;
  monster: MonsterHudData | null;
  drawer: DrawerViewModel | null;
  mutationToast: { text: string; trait: MutationTrait } | null;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetZoom: number;
  scoutMode: boolean;
  eyeDragging: boolean;
  mapPanning: boolean;
  panVx: number;
  panVy: number;
}

export interface JoystickState {
  active: boolean;
  sx: number;
  sy: number;
  cx: number;
  cy: number;
}
