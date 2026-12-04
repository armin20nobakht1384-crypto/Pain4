export type Role = 'survivor' | 'monster';
export type GameMode = 'TITLE' | 'MATCHMAKING' | 'PLAYING' | 'PAUSED' | 'ENDED';
export type GamePhase = 'PREP' | 'NIGHT' | 'DAY';
export type BannerTone = 'prep' | 'night' | 'day' | '';
export type EventFeedTone = 'danger' | 'warn' | 'info';
export type FloorStyle = 'wood' | 'checker' | 'slate' | 'velvet' | 'terra' | 'rug';
export type BuildingKind = 'printer' | 'turret' | 'frost' | 'drone' | 'overclock';
export type SurvivorAnimState = 'IDLE' | 'WALK' | 'SLEEP' | 'AIM' | 'SHOOT' | 'HURT' | 'DEAD';
export type MonsterAnimState = 'IDLE' | 'WALK' | 'ATTACK' | 'ROAR' | 'DASH' | 'HURT';
export type MonsterSkillKey = 'roar' | 'frenzy' | 'dash';
export type BlackMarketAction = 'sellEmerald';
export type MutationTrait = 'inferno' | 'cryo' | 'volt' | 'siphon' | 'exec';

export type MonsterAtkPhase = 'idle' | 'windup' | 'cleave' | 'recover';
export type BotMood = 'CALM' | 'ALERT' | 'PANIC' | 'COWER';

export type EnemyAtkPhase = 'idle' | 'windup' | 'strike' | 'recover';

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
  | 'lose'
  | 'clawWindup'
  | 'turretLock'
  | 'doorGroan'
  | 'panicGasp'
  | 'dodgeWhoosh'
  | 'perfectDodge'
  | 'swordWindup'
  | 'swordSlash'
  | 'clubWindup'
  | 'clubBonk'
  | 'gateCreak'
  | 'shrineIgnite'
  | 'noiseRipple'
  | 'distantGrowl';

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
  lockT?: number;
  lockMaxT?: number;
  lockTx?: number;
  lockTy?: number;
  lockActive?: boolean;
  lockChirpDone?: boolean;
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
  powerCutT: number;
  doorStressPulse?: number;
  doorZoneAlert?: number;
  doorSuppressedT?: number;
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
  powerCutUses: number;
  powerCutCd: number;
  mimicCrateCd: number;
  stunT: number;
  sirenT: number;
  trapStalkerTrailT: number;
  trapStalkerTickT: number;
  botMood?: BotMood;
  panicAlertT?: number;
  glanceT?: number;
  glanceAngle?: number;
  moveVelX?: number;
  moveVelY?: number;
  dodgeT?: number;
  dodgeCd?: number;
  dodgeMaxCd?: number;
  dodgeIframeT?: number;
  dodgeDirX?: number;
  dodgeDirY?: number;
  perfectBuffT?: number;
  perfectFlashT?: number;
  dodgeAfterimages?: Array<{ x: number; y: number; ang: number; a: number; col: string }>;
  dodgeBufferT?: number;
  wardSpeedT?: number;
  gateCreakCdT?: number;
  wasInForest?: boolean;
}

export interface WoodsTree {
  id: number;
  x: number;
  y: number;
  r: number;
  canopyR: number;
  variant: number;
  wing?: 'north' | 'west' | 'east';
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
  aimAngle?: number;
  weaponVariant?: 0 | 1 | 2;
  atkPhase?: EnemyAtkPhase;
  atkPhaseT?: number;
  atkWindupDur?: number;
  atkHeading?: number;
  lungeX?: number;
  lungeY?: number;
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
  evolutionStage: number;
  scale: number;
  blackoutT: number;
  blackoutCd: number;
  evolutions: MonsterEvoId[];
  siegeHitCount: number;
  phantomStepT: number;
  phantomStepCd: number;
  atkPhase?: MonsterAtkPhase;
  atkPhaseT?: number;
  atkWindupDur?: number;
  atkHeading?: number;
  atkTargetType?: 'survivor' | 'door' | 'demon' | null;
  atkTargetId?: string | number | null;
  atkManual?: boolean;
  moveVelX?: number;
  moveVelY?: number;
  siegeArmorT?: number;
  outOfCombatT?: number;
  dodgeT?: number;
  dodgeCd?: number;
  dodgeMaxCd?: number;
  dodgeIframeT?: number;
  dodgeDirX?: number;
  dodgeDirY?: number;
  perfectBuffT?: number;
  perfectFlashT?: number;
}

export type MonsterEvoId = 'emp_roar' | 'trap_stalker' | 'siege_breaker' | 'phantom_step';

export interface MonsterEvoOfferState {
  tier: 1 | 2 | null;
  options: MonsterEvoId[];
  timer: number;
  resolved: boolean;
}

export interface MimicCrate {
  id: number;
  ownerId: string;
  x: number;
  y: number;
}

export interface CrimsonFootprint {
  id: number;
  x: number;
  y: number;
  survivorId: string;
  timer: number;
}

export type NightEventId = 'door_rust' | 'greed_fog' | 'blood_moon';

export interface NightEventState {
  id: NightEventId;
  timer: number;
}

export interface GreedFogPack {
  id: number;
  x: number;
  y: number;
  cash: number;
  emeralds: number;
}

export type SupplyDropRewardType = 'emerald' | 'cash' | 'upgrade';

export interface SupplyDropState {
  active: boolean;
  x: number;
  y: number;
  timer: number;
  rewardType: SupplyDropRewardType;
}

export interface RuinLootPile {
  id: number;
  x: number;
  y: number;
  cash: number;
  emeralds: number;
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
  col?: string;
  radius?: number;
  spread?: number;
  kind?: 'claw' | 'sword' | 'thrust' | 'club' | 'perfect';
}

export interface NoiseRipple {
  id: number;
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  loudness: number; // Hearing radius for zombies/monster
  col: string;
}

export interface ForestShrine {
  id: number;
  wing: 'north' | 'west' | 'east';
  name: string;
  x: number;
  y: number;
  radius: number;
  litT: number;      // Remaining seconds of warm sanctuary light
  maxLitT: number;
  cooldownT: number; // Cooldown after light fades before re-ignition
  channelT: number;  // Progress (0..1.2s) while a survivor stands near it
  channelDur: number;
  pulseSeed: number;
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
  | { type: 'sabotagePowerCut'; targetRoomId: number }
  | { type: 'sabotageMimicCrate'; x?: number; y?: number }
  | { type: 'mutateStructure'; slotIdx: number }
  | { type: 'toggleHunt' }
  | { type: 'emergencyRepair' }
  | { type: 'fireShotgun' }
  | { type: 'attack' }
  | { type: 'hiss' }
  | { type: 'useSkill'; skill: MonsterSkillKey }
  | { type: 'monsterBlackout' }
  | { type: 'monsterPhantomStep' }
  | { type: 'selectMonsterEvo'; evoId: MonsterEvoId }
  | { type: 'selectContract'; contractId: string | null }
  | { type: 'dodge' }
  | {
      type: 'botMood';
      mood: BotMood;
      triggerAlert?: boolean;
      glanceAngle?: number;
      glanceDur?: number;
    };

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
  readonly dayCount: number;
  readonly nightCount: number;
  readonly rooms: readonly Room[];
  readonly survivors: readonly Survivor[];
  readonly monster: Monster | null;
  readonly woodsTrees: readonly WoodsTree[];
  readonly lootCrates: readonly LootCrate[];
  readonly woodsEmeralds: readonly WoodsEmerald[];
  readonly zombies: readonly WoodlandZombie[];
  readonly supplyDrop: SupplyDropState | null;
  readonly ruinLoot: readonly RuinLootPile[];
  readonly mimicCrates: readonly MimicCrate[];
  readonly crimsonFootprints: readonly CrimsonFootprint[];
  readonly greedPacks: readonly GreedFogPack[];
  readonly nightEvent: NightEventState | null;
  readonly nightEventTelegraph: NightEventState | null;
  readonly noiseRipples?: readonly NoiseRipple[];
  readonly forestShrines?: readonly ForestShrine[];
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
  powerCutT?: number;
}

export interface BlackMarketMutateOption {
  slotIdx: number;
  kind: BuildingKind;
  name: string;
  lv: number;
  mutation: MutationTrait | null;
}

export interface BlackMarketToolInfo {
  id: 'blood_bait' | 'power_cut' | 'mimic_crate';
  name: string;
  unlocked: boolean;
  costLabel: string;
  cd: number;
  active: boolean;
}

export interface BlackMarketDrawerData {
  emeralds: number;
  cash: number;
  sellCash: number;
  baitCost: number;
  baitCd: number;
  baitActiveRoomId: number | null;
  baitActiveTimer: number;
  sabotageUnlocked: boolean;
  powerCutCost: number;
  powerCutCd: number;
  powerCutDur: number;
  mimicCrateCost: number;
  mimicCrateCd: number;
  mimicCrateActive: boolean;
  tools: BlackMarketToolInfo[];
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
  dodgeCd: number;
  dodgeMaxCd: number;
  dodgeActive: boolean;
  perfectBuffT: number;
  incomingThreat: boolean;
}

export interface MonsterHudData {
  lv: number;
  xp: number;
  nextXp: number;
  isMaxLv: boolean;
  evolutionStage: number;
  evolutions: MonsterEvoId[];
  blackoutT: number;
  blackoutCd: number;
  phantomStepT: number;
  phantomStepCd: number;
  siegeHitCount: number;
  dodgeCd: number;
  dodgeMaxCd: number;
  dodgeActive: boolean;
  perfectBuffT: number;
  incomingThreat: boolean;
  skills: {
    roar: { cd: number; act: number };
    frenzy: { cd: number; act: number };
    dash: { cd: number; act: number };
  };
}

export interface SabotageHudData {
  unlocked: boolean;
  powerCutCost: number;
  powerCutCd: number;
  mimicCrateCd: number;
  mimicCrateActive: boolean;
  activePowerCuts: Array<{ roomId: number; timer: number }>;
}

export interface SirenBeaconHud {
  survivorId: string;
  x: number;
  y: number;
  timer: number;
}

export interface ContractOfferState {
  options: string[];
  timer: number;
  activeId: string | null;
  resolved: boolean;
}

export interface HudSnapshot {
  mode: GameMode;
  phase: GamePhase;
  phaseTimer: number;
  matchTimer: number;
  dayCount: number;
  nightCount: number;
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
  contractOffer?: ContractOfferState;
  supplyDrop: SupplyDropState | null;
  ruinLoot: RuinLootPile[];
  blackoutT: number;
  blackoutCd: number;
  sabotageUnlocked: boolean;
  sabotage: SabotageHudData | null;
  survivorStunT: number;
  survivorSirenT: number;
  mimicCrates: MimicCrate[];
  activeSirens: SirenBeaconHud[];
  crimsonFootprints: CrimsonFootprint[];
  monsterEvoOffer: MonsterEvoOfferState;
  monsterEvolutions: MonsterEvoId[];
  defenderScreenShake: boolean;
  nightEventTelegraph: NightEventState | null;
  nightEvent: NightEventState | null;
  greedPacks: GreedFogPack[];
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
