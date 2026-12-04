import React, { useEffect, useRef, useState } from 'react';
import { playSirenCue, playTelegraphCue } from '../game/audio';
import { Config } from '../game/config';
import type {
  BannerTone,
  BuildingKind,
  DrawerActionItem,
  EventFeedTone,
  GameCommand,
  HudSnapshot,
  MonsterEvoId,
  MonsterSkillKey,
  NightEventId,
} from '../game/types';
import {
  BedIcon,
  BoltIcon,
  ClawIcon,
  CrosshairIcon,
  DashIcon,
  DoorIcon,
  DroneIcon,
  EyeIcon,
  FrenzyIcon,
  FrostIcon,
  HomeIcon,
  PauseIcon,
  PrinterIcon,
  RoarIcon,
  SoundOffIcon,
  SoundOnIcon,
  SunIcon,
  TurretIcon,
  WrenchIcon,
} from './Icons';
import { Minimap } from './Minimap';

export type BlackMarketCurrency = 'cash' | 'emerald';

export type InMatchBlackMarketItemId =
  | 'bm_door_boost'
  | 'bm_bed_boost'
  | 'bm_turret_kit'
  | 'bm_blood_cannon'
  | 'bm_door_shield'
  | 'bm_power_boost'
  | 'bm_omega_frost'
  | 'bm_aegis_defense';

export interface InMatchBlackMarketLevelDef {
  level: 1 | 2 | 3 | 4;
  upgradeCost: number;
  emeraldCap: number;
  emeraldRate: number;
  unlockSummary: string;
}

export interface InMatchBlackMarketItemDef {
  id: InMatchBlackMarketItemId;
  minLevel: 1 | 2 | 3 | 4;
  name: string;
  desc: string;
  cashCost: number;
  emeraldCost: number;
  accent: string;
}

export interface InMatchBlackMarketState {
  level: number; // 0 = Ruined, 1..4 = Active Market Level
  emeraldsExchanged: number;
}

export const IN_MATCH_BM_LEVELS: readonly InMatchBlackMarketLevelDef[] = [
  {
    level: 1,
    upgradeCost: 150,
    emeraldCap: 1,
    emeraldRate: 100,
    unlockSummary: 'Cap 1 Emerald @ $100 · Basic room items',
  },
  {
    level: 2,
    upgradeCost: 500,
    emeraldCap: 3,
    emeraldRate: 150,
    unlockSummary: 'Cap 3 Emeralds @ $150 · Blood Cannon',
  },
  {
    level: 3,
    upgradeCost: 1300,
    emeraldCap: 6,
    emeraldRate: 250,
    unlockSummary: 'Cap 6 Emeralds @ $250 · Door Shield & Power Boost',
  },
  {
    level: 4,
    upgradeCost: 3000,
    emeraldCap: 10,
    emeraldRate: 400,
    unlockSummary: 'Cap 10 Emeralds @ $400 · Top-tier room defenses',
  },
] as const;

export const IN_MATCH_BM_ITEMS: readonly InMatchBlackMarketItemDef[] = [
  {
    id: 'bm_door_boost',
    minLevel: 1,
    name: 'Reinforce Door',
    desc: '+1 Door Lv & restore full HP',
    cashCost: 60,
    emeraldCost: 1,
    accent: '#38bdf8',
  },
  {
    id: 'bm_bed_boost',
    minLevel: 1,
    name: 'Bed Boost',
    desc: '+1 Bed Lv for faster cash',
    cashCost: 70,
    emeraldCost: 1,
    accent: '#60a5fa',
  },
  {
    id: 'bm_turret_kit',
    minLevel: 1,
    name: 'Auto-Turret Kit',
    desc: 'Deploy or upgrade a room turret',
    cashCost: 90,
    emeraldCost: 1,
    accent: '#34d399',
  },
  {
    id: 'bm_blood_cannon',
    minLevel: 2,
    name: 'Blood Cannon',
    desc: 'Omega Laser + Executioner 2.2x Crit',
    cashCost: 1500,
    emeraldCost: 4,
    accent: '#f43f5e',
  },
  {
    id: 'bm_door_shield',
    minLevel: 3,
    name: 'Emergency Door Shield',
    desc: 'Full heal +600 Max Door HP & reset CD',
    cashCost: 450,
    emeraldCost: 2,
    accent: '#22d3ee',
  },
  {
    id: 'bm_power_boost',
    minLevel: 3,
    name: 'Room Power Boost',
    desc: 'Deploy/upgrade Overclock & clear Cut',
    cashCost: 550,
    emeraldCost: 2,
    accent: '#fbbf24',
  },
  {
    id: 'bm_omega_frost',
    minLevel: 4,
    name: 'Omega Frost Spire',
    desc: 'Max Lv.4 Absolute Zero Cryo Coil',
    cashCost: 1800,
    emeraldCost: 5,
    accent: '#38bdf8',
  },
  {
    id: 'bm_aegis_defense',
    minLevel: 4,
    name: 'Aegis Nano-Swarm',
    desc: 'Max Lv.4 Repair Drone +1000 Door HP',
    cashCost: 2200,
    emeraldCost: 6,
    accent: '#a78bfa',
  },
] as const;

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  scoutActive: boolean;
  banner: { text: string; tone: BannerTone } | null;
  eventFeed: { text: string; tone: EventFeedTone } | null;
  blackMarketState: InMatchBlackMarketState;
  onBlackMarketUpgrade: () => void;
  onBlackMarketExchangeEmerald: () => void;
  onBlackMarketBuyItem: (itemId: InMatchBlackMarketItemId, currency: BlackMarketCurrency) => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onDispatch: (cmd: GameCommand) => void;
  onCloseDrawer: () => void;
  onPreviewBuildKind: (kind: BuildingKind | null) => void;
  onToggleScout: () => void;
  onScoutZoomIn: () => void;
  onScoutZoomOut: () => void;
  onScoutFit: () => void;
  onEyeDrag: (dragging: boolean, normDx?: number, normDy?: number) => void;
  onAttachMinimap: (canvas: HTMLCanvasElement | null) => void;
  onJumpMinimap: (nx: number, ny: number) => void;
}

function renderStructureIcon(icon?: DrawerActionItem['icon']) {
  switch (icon) {
    case 'printer':
      return <PrinterIcon className="w-4 h-4 text-emerald-400 shrink-0" />;
    case 'turret':
      return <TurretIcon className="w-4 h-4 text-sky-400 shrink-0" />;
    case 'frost':
      return <FrostIcon className="w-4 h-4 text-cyan-300 shrink-0" />;
    case 'drone':
      return <DroneIcon className="w-4 h-4 text-teal-300 shrink-0" />;
    case 'overclock':
      return <BoltIcon className="w-4 h-4 text-amber-300 shrink-0" />;
    default:
      return null;
  }
}

const MONSTER_EVO_META: Record<
  MonsterEvoId,
  { name: string; tag: string; desc: string; border: string; badge: string }
> = {
  emp_roar: {
    name: 'EMP ROAR',
    tag: 'PASSIVE',
    desc: 'Blackout stuns all Survivor turrets for 4s',
    border: 'border-purple-400/80 bg-[#1a0b2e]/95',
    badge: 'text-purple-300',
  },
  trap_stalker: {
    name: 'TRAP STALKER',
    tag: 'PASSIVE',
    desc: 'Drop & Ruin thieves leave 8s trails (+20% SPD)',
    border: 'border-rose-400/80 bg-[#2d0914]/95',
    badge: 'text-rose-300',
  },
  siege_breaker: {
    name: 'SIEGE BREAKER',
    tag: 'PASSIVE',
    desc: 'Every 4th door hit deals 2X dmg + screen shake',
    border: 'border-amber-400/80 bg-[#2b1806]/95',
    badge: 'text-amber-300',
  },
  phantom_step: {
    name: 'PHANTOM STEP',
    tag: 'ACTIVE • 22s CD',
    desc: '3s spectral phase immune to turret fire',
    border: 'border-cyan-400/80 bg-[#07212c]/95',
    badge: 'text-cyan-300',
  },
};

const NIGHT_EVENT_TELEGRAPH_LABEL: Record<NightEventId, string> = {
  door_rust: 'DOOR RUST INCOMING',
  greed_fog: 'GREED FOG',
  blood_moon: 'BLOOD MOON',
};

const NIGHT_EVENT_ACTIVE_LABEL: Record<NightEventId, { title: string; style: string }> = {
  door_rust: {
    title: 'DOOR RUST • DRONES 50%',
    style: 'border-amber-400 bg-[#2b1506]/96 text-amber-100 shadow-[0_6px_18px_rgba(245,158,11,0.5)]',
  },
  greed_fog: {
    title: 'GREED FOG • PACKS SPAWNED',
    style: 'border-emerald-400 bg-[#07241a]/96 text-emerald-100 shadow-[0_6px_18px_rgba(16,185,129,0.5)]',
  },
  blood_moon: {
    title: 'BLOOD MOON • 2X CASH & FRENZY',
    style: 'border-rose-400 bg-[#3a0714]/96 text-rose-100 shadow-[0_6px_18px_rgba(244,63,94,0.55)]',
  },
};



export function GameHud({
  hud,
  muted,
  scoutActive,
  banner,
  eventFeed,
  blackMarketState,
  onBlackMarketUpgrade,
  onBlackMarketExchangeEmerald,
  onBlackMarketBuyItem,
  onToggleMute,
  onTogglePause,
  onDispatch,
  onCloseDrawer,
  onPreviewBuildKind,
  onToggleScout,
  onScoutZoomIn,
  onScoutZoomOut,
  onScoutFit,
  onEyeDrag,
  onAttachMinimap,
  onJumpMinimap,
}: GameHudProps) {
  const eyeStateRef = useRef<{
    pid: number | null;
    sx: number;
    sy: number;
    moved: boolean;
  }>({ pid: null, sx: 0, sy: 0, moved: false });

  // 280ms mobile ghost-click guard: prevents delayed synthetic clicks after pointerup from
  // hitting freshly mounted drawer build/action buttons and auto-placing a Turret or Printer.
  const drawerOpenedAtRef = useRef<number>(0);
  const prevDrawerKeyRef = useRef<string | null>(null);
  const drawerSlotIdx =
    hud.drawer?.items.reduce<number | null>((acc, item) => {
      if (acc !== null) return acc;
      const cmd = item.command;
      if (cmd && 'slotIdx' in cmd && typeof cmd.slotIdx === 'number') return cmd.slotIdx;
      return null;
    }, null) ?? null;
  const drawerKey = hud.drawer
    ? drawerSlotIdx !== null
      ? `slot:${drawerSlotIdx}:${hud.drawer.layout ?? 'std'}`
      : hud.drawer.items.some((item) => item.id.includes('black-market') || item.id.includes('emerald'))
        ? `blackMarket:${hud.drawer.title}`
        : hud.drawer.items.some((item) => item.id.includes('bed'))
          ? 'bed'
          : hud.drawer.items.some((item) => item.id.includes('door'))
            ? 'door'
            : `${hud.drawer.title}::${hud.drawer.layout ?? 'std'}`
    : null;
  const [sabotageTargetMode, setSabotageTargetMode] = useState<'bait' | 'powerCut' | null>(null);
  const [bmDrawerTab, setBmDrawerTab] = useState<'market' | 'sabotage'>('market');
  const [bmPayCurrency, setBmPayCurrency] = useState<BlackMarketCurrency>('cash');
  const prevTelegraphIdRef = useRef<string | null>(null);
  const prevSirenCountRef = useRef<number>(0);

  if (drawerKey !== prevDrawerKeyRef.current) {
    prevDrawerKeyRef.current = drawerKey;
    drawerOpenedAtRef.current = drawerKey ? performance.now() : 0;
  }

  useEffect(() => {
    setSabotageTargetMode(null);
    setBmDrawerTab('market');
  }, [drawerKey]);

  const telegraphId = hud.nightEventTelegraph?.id ?? null;
  useEffect(() => {
    if (telegraphId && telegraphId !== prevTelegraphIdRef.current) {
      playTelegraphCue(muted);
    }
    prevTelegraphIdRef.current = telegraphId;
  }, [telegraphId, muted]);

  const sirenCount = hud.activeSirens.length;
  useEffect(() => {
    if (sirenCount > prevSirenCountRef.current) {
      playSirenCue(muted);
    }
    prevSirenCountRef.current = sirenCount;
  }, [sirenCount, muted]);

  const isDrawerGuarded = () =>
    drawerOpenedAtRef.current > 0 &&
    performance.now() - drawerOpenedAtRef.current < Config.DRAWER_INPUT_GUARD_MS;

  const handleEyeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    eyeStateRef.current = {
      pid: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
    };
  };

  const handleEyeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = eyeStateRef.current;
    if (e.pointerId !== st.pid) return;
    const dx = e.clientX - st.sx;
    const dy = e.clientY - st.sy;
    if (Math.hypot(dx, dy) > 8) {
      st.moved = true;
      onEyeDrag(true, dx / 36, dy / 36);
    }
  };

  const handleEyeEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = eyeStateRef.current;
    if (e.pointerId !== st.pid) return;
    st.pid = null;
    onEyeDrag(false, 0, 0);
    if (!st.moved) {
      onToggleScout();
    }
    e.currentTarget.blur();
  };

  const phaseStyle =
    hud.phase === 'PREP'
      ? 'border-sky-400/55 text-sky-300'
      : hud.phase === 'NIGHT'
        ? 'border-rose-500/70 text-rose-300'
        : 'border-amber-400/85 text-amber-200 bg-[#3a2507]/95';

  const phaseLabel =
    hud.phase === 'PREP' ? 'PREP' : hud.phase === 'NIGHT' ? 'NIGHT' : 'DAY';

  const bossHpPct =
    hud.monsterMaxHp > 0 ? Math.max(0, Math.min(100, (hud.monsterHp / hud.monsterMaxHp) * 100)) : 0;

  const surv = hud.survivor;
  const mons = hud.monster;

  const canUpgradeDoor = Boolean(
    surv && surv.roomId !== null && surv.doorCost !== null && !surv.doorBroken && surv.cash >= surv.doorCost,
  );
  const showEmergencyRepair = Boolean(
    surv && surv.inOwnRoom && !surv.doorBroken && surv.doorHp < surv.doorMaxHp,
  );
  const canEmergencyRepair = Boolean(
    showEmergencyRepair && surv && surv.repairCd <= 0 && !surv.repairActive,
  );
  const showShotgunFire = Boolean(
    surv &&
      surv.gunLv > 0 &&
      ((hud.phase === 'NIGHT' && surv.inOwnRoom) || (surv.inWoods && !surv.inOwnRoom)),
  );
  const canFireShotgun = Boolean(showShotgunFire && surv && surv.shotgunCd <= 0);
  const canUpgradeBed = Boolean(
    surv && surv.roomId !== null && surv.bedCost !== null && surv.cash >= surv.bedCost,
  );
  const canUpgradeGun = Boolean(surv && surv.gunCost !== null && surv.cash >= surv.gunCost);
  const canHunt = Boolean(
    surv && surv.roomId !== null && (surv.isHunting || surv.inWoods || hud.phase === 'DAY'),
  );

  const showBanner = Boolean(
    banner && !(hud.phase === 'PREP' && banner.tone === 'prep'),
  );

  return (
    <div
      data-testid="game-hud"
      className={`absolute inset-0 z-15 pointer-events-none flex flex-col justify-between p-2.5 ${
        hud.defenderScreenShake && hud.playerRole === 'survivor'
          ? 'ring-2 ring-inset ring-rose-500/80'
          : ''
      }`}
    >
      {/* CONSOLIDATED SINGLE TOP BAR + NON-OVERLAPPING ALERT/MINIMAP ROW */}
      <div className="flex flex-col gap-1.5">
        {/* ONE Compact Top Bar: [Phase/Timer] | [Monster HP Bar] | [Alive Count] | [Audio/Pause] */}
        <div
          data-testid="consolidated-top-bar"
          className="pointer-events-auto flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#090d16]/94 border border-white/14 shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
        >
          {/* Phase / Timer */}
          <div
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-black font-mono-num tabular-nums whitespace-nowrap shrink-0 ${phaseStyle}`}
          >
            <span>{phaseLabel}</span>
            <span>{hud.phaseTimer}s</span>
          </div>

          <span className="w-px h-4 bg-white/12 shrink-0" aria-hidden="true" />

          {/* Compact Monster HP Bar */}
          <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
            <div className="flex items-center justify-between gap-1 leading-none">
              <span className="text-[8.5px] font-black tracking-wider text-rose-300 uppercase whitespace-nowrap">
                LV.{hud.monsterLv}
              </span>
              <span className="text-[8.5px] font-bold font-mono-num tabular-nums text-rose-200/90 whitespace-nowrap">
                {hud.monsterHp}/{hud.monsterMaxHp}
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/12 rounded-full overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-[width] duration-100"
                style={{ width: `${bossHpPct}%` }}
              />
            </div>
          </div>

          <span className="w-px h-4 bg-white/12 shrink-0" aria-hidden="true" />

          {/* Alive Survivors Count */}
          <div
            title="Alive Survivors"
            className="flex items-center gap-1 text-[10px] font-extrabold font-mono-num tabular-nums text-slate-200 whitespace-nowrap shrink-0"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              {hud.aliveSurvivors}/{hud.totalSurvivors}
            </span>
          </div>

          <span className="w-px h-4 bg-white/12 shrink-0" aria-hidden="true" />

          {/* Audio & Pause Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
              title={muted ? 'Unmute Sound (M)' : 'Mute Sound (M)'}
              onClick={(e) => {
                onToggleMute();
                e.currentTarget.blur();
              }}
              className="w-7 h-7 rounded-lg bg-white/6 hover:bg-white/12 border border-white/12 text-slate-200 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
            >
              {muted ? <SoundOffIcon className="w-3.5 h-3.5" /> : <SoundOnIcon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause Game"
              title="Pause (P / Esc)"
              onClick={(e) => {
                onTogglePause();
                e.currentTarget.blur();
              }}
              className="w-7 h-7 rounded-lg bg-white/6 hover:bg-white/12 border border-white/12 text-slate-200 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
            >
              <PauseIcon className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/*
          DEDICATED NOTIFICATION STACK + TOP-RIGHT MINIMAP ROW
          Normal flex flow guarantees alerts and Minimap have clean breathing room with zero overlap.
        */}
        <div className="flex items-start justify-between gap-2 pt-0.5">
          {/* Left/Center Stacked Alerts & Survivor Economy Chips */}
          <div
            data-testid="notification-stack"
            className="flex-1 min-w-0 flex flex-col items-start gap-1.5"
          >
            {hud.playerRole === 'survivor' && surv && (
              <div className="flex items-center gap-1 shrink-0">
                <div
                  data-testid="hud-cash"
                  className="pointer-events-auto flex items-baseline gap-1 px-2 py-0.5 rounded-lg bg-[#090d16]/92 border border-emerald-500/35 text-[11px] font-extrabold font-mono-num text-emerald-400 whitespace-nowrap shrink-0"
                >
                  <span>${surv.cash}</span>
                  <span className="text-[9px] text-emerald-300/90">+{surv.incomeRate}/s</span>
                </div>
                <div
                  data-testid="hud-emeralds"
                  title="Cursed Emeralds (Found deep in the Cursed Woods)"
                  className="pointer-events-auto flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#071814]/92 border border-emerald-400/55 text-[11px] font-extrabold font-mono-num text-emerald-300 whitespace-nowrap shrink-0"
                >
                  <span className="text-[10.5px] leading-none" aria-hidden="true">💎</span>
                  <span>{surv.emeralds}</span>
                </div>
              </div>
            )}

            {scoutActive && (
              <div
                data-testid="scout-banner"
                className="pointer-events-auto flex items-center gap-1.5 bg-[#3d2807]/95 border border-[#f5b942] text-amber-100 rounded-lg px-2 py-1 text-[9.5px] font-extrabold tracking-wide shadow-[0_4px_14px_rgba(0,0,0,0.65)] max-w-full"
              >
                <span className="whitespace-nowrap">SCOUT MODE • DRAG &amp; PINCH</span>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    onToggleScout();
                    e.currentTarget.blur();
                  }}
                  className="px-1.5 py-0.5 rounded bg-[#f5b942] text-slate-950 text-[8.5px] font-black uppercase tracking-wider shrink-0 cursor-pointer"
                >
                  Return
                </button>
              </div>
            )}

            {hud.nightEventTelegraph && (
              <div
                data-testid="telegraph-warning-banner"
                className="animate-pulse rounded-lg px-2.5 py-1.5 text-[10.5px] font-black tracking-wide shadow-[0_6px_20px_rgba(244,63,94,0.55)] border-2 border-amber-300 bg-[#3d0816]/96 text-amber-100 max-w-full leading-snug"
              >
                {NIGHT_EVENT_TELEGRAPH_LABEL[hud.nightEventTelegraph.id]} •{' '}
                {hud.nightEventTelegraph.timer.toFixed(1)}s
              </div>
            )}

            {!hud.nightEventTelegraph && hud.nightEvent && (
              <div
                data-testid="night-event-active-banner"
                className={`rounded-lg px-2.5 py-1 text-[10px] font-black tracking-wide border max-w-full leading-snug ${NIGHT_EVENT_ACTIVE_LABEL[hud.nightEvent.id].style}`}
              >
                {NIGHT_EVENT_ACTIVE_LABEL[hud.nightEvent.id].title}{' '}
                {Math.max(1, Math.ceil(hud.nightEvent.timer))}s
              </div>
            )}

            {hud.activeSirens.length > 0 && (
              <div
                data-testid="mimic-siren-banner"
                className="animate-pulse rounded-lg px-2.5 py-1.5 text-[10.5px] font-black tracking-wide shadow-[0_6px_20px_rgba(225,29,72,0.65)] border-2 border-rose-400 bg-[#4c0519]/96 text-rose-100 max-w-full leading-snug"
              >
                {hud.survivorSirenT > 0
                  ? `MIMIC SIREN! EXPOSED ${Math.ceil(hud.survivorSirenT)}s`
                  : `MIMIC SIREN! ${Math.ceil(hud.activeSirens[0].timer)}s`}
              </div>
            )}

            {hud.survivorStunT > 0 && (
              <div
                data-testid="survivor-stun-banner"
                className="rounded-lg px-2.5 py-1 text-[10px] font-black tracking-wide border border-amber-400 bg-[#2a1705]/95 text-amber-200 max-w-full leading-snug"
              >
                STUNNED! {hud.survivorStunT.toFixed(1)}s
              </div>
            )}

            {hud.blackoutT > 0 && (
              <div
                data-testid="blackout-alert-banner"
                className="animate-pulse rounded-lg px-2.5 py-1 text-[10px] font-black tracking-wide shadow-[0_6px_18px_rgba(124,58,237,0.5)] border border-purple-400 bg-[#1a092c]/95 text-purple-100 max-w-full leading-snug"
              >
                BLACKOUT SHROUD ACTIVE! {Math.ceil(hud.blackoutT)}s
              </div>
            )}

            {hud.supplyDrop?.active && (
              <div
                data-testid="supply-drop-alert-banner"
                className="rounded-lg px-2.5 py-1 text-[10px] font-black tracking-wide shadow-[0_6px_18px_rgba(245,158,11,0.45)] border border-amber-400 bg-[#2a1a06]/95 text-amber-200 max-w-full leading-snug"
              >
                CURSED DROP SPAWNED! {Math.max(1, Math.ceil(hud.supplyDrop.timer))}s
              </div>
            )}

            {surv?.extractionPanic && (
              <div
                data-testid="extraction-panic-banner"
                className="animate-pulse rounded-lg px-2.5 py-1.5 text-[10.5px] font-black tracking-wide shadow-[0_6px_20px_rgba(225,29,72,0.55)] border-2 border-amber-300 bg-[#52081a]/95 text-amber-100 max-w-full leading-snug"
              >
                NIGHT IN {surv.extractionSeconds}s — GET TO YOUR ROOM!
              </div>
            )}

            {showBanner && banner && (
              <div
                data-testid="banner-toast"
                className={`rounded-lg px-2.5 py-1.5 text-[10.5px] font-extrabold tracking-wide shadow-[0_6px_18px_rgba(0,0,0,0.65)] border max-w-full leading-snug ${
                  banner.tone === 'day'
                    ? 'bg-[#2a1f06]/95 border-amber-400 text-amber-100'
                    : banner.tone === 'night'
                      ? 'bg-[#2b0913]/95 border-rose-500 text-rose-100'
                      : 'bg-[#0c1424]/95 border-sky-400/70 text-sky-100'
                }`}
              >
                {banner.text}
              </div>
            )}

            {eventFeed && (
              <div
                data-testid="live-event-feed"
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-bold tracking-wide shadow-[0_4px_12px_rgba(0,0,0,0.6)] border max-w-full ${
                  eventFeed.tone === 'danger'
                    ? 'bg-[#240710]/92 border-rose-500/65 text-rose-200'
                    : eventFeed.tone === 'warn'
                      ? 'bg-[#241606]/92 border-amber-400/60 text-amber-100'
                      : 'bg-[#0c1424]/92 border-sky-400/50 text-sky-100'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    eventFeed.tone === 'danger'
                      ? 'bg-rose-500'
                      : eventFeed.tone === 'warn'
                        ? 'bg-amber-400'
                        : 'bg-sky-400'
                  }`}
                />
                <span className="truncate">{eventFeed.text}</span>
              </div>
            )}
          </div>

          {/* Right Edge: Compact Tactical Minimap with clear breathing room */}
          <div className="shrink-0 mt-0.5">
            <Minimap
              onAttachCanvas={onAttachMinimap}
              onJumpToNormalized={onJumpMinimap}
            />
          </div>
        </div>
      </div>

      {/* RIGHT EDGE: EYE ICON (LOOK/BACK) + FLOATING SCOUT ZOOM CONTROLS (zero overlap with Minimap or bottom dock) */}
      <div className="pointer-events-none absolute right-2.5 top-[55%] -translate-y-1/2 z-18 flex flex-col items-center gap-1.5">
        <button
          type="button"
          tabIndex={-1}
          data-testid="eye-pad"
          aria-label={scoutActive ? 'Exit Scout Mode' : 'Scout Map — Hold & Drag or Tap'}
          title="Hold & Drag or Tap to Scout Map (E)"
          onPointerDown={handleEyeDown}
          onPointerMove={handleEyeMove}
          onPointerUp={handleEyeEnd}
          onPointerCancel={handleEyeEnd}
          className={`pointer-events-auto touch-none w-[46px] h-[46px] rounded-full flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors shadow-[0_6px_18px_rgba(0,0,0,0.72)] ${
            scoutActive
              ? 'bg-[#2a1c06]/95 border-2 border-[#f5b942] text-amber-200 shadow-[0_0_18px_rgba(245,185,66,0.55)]'
              : 'bg-[#101829]/95 border-2 border-slate-400/45 text-slate-200 hover:border-slate-300/70'
          }`}
        >
          <EyeIcon className="w-4 h-4" />
          <span className="text-[7.5px] font-black tracking-[0.1em] leading-none">
            {scoutActive ? 'BACK' : 'LOOK'}
          </span>
        </button>

        {scoutActive && (
          <div
            data-testid="scout-zoom-controls"
            className="pointer-events-auto flex flex-col items-center gap-1"
          >
            <button
              type="button"
              tabIndex={-1}
              data-testid="scout-zoom-in"
              aria-label="Zoom In"
              onClick={(e) => {
                onScoutZoomIn();
                e.currentTarget.blur();
              }}
              className="w-8 h-8 rounded-full bg-[#101829]/95 border border-amber-400/60 text-amber-100 hover:border-amber-300 text-base font-black leading-none flex items-center justify-center cursor-pointer active:scale-92 transition-transform shadow-[0_4px_14px_rgba(0,0,0,0.7)]"
            >
              +
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="scout-zoom-out"
              aria-label="Zoom Out"
              onClick={(e) => {
                onScoutZoomOut();
                e.currentTarget.blur();
              }}
              className="w-8 h-8 rounded-full bg-[#101829]/95 border border-amber-400/60 text-amber-100 hover:border-amber-300 text-base font-black leading-none flex items-center justify-center cursor-pointer active:scale-92 transition-transform shadow-[0_4px_14px_rgba(0,0,0,0.7)]"
            >
              −
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="scout-zoom-fit"
              aria-label="Fit Full Map Overview"
              onClick={(e) => {
                onScoutFit();
                e.currentTarget.blur();
              }}
              className="w-8 h-8 rounded-full bg-[#2a1c06]/95 border border-[#f5b942] text-amber-200 hover:text-white text-[8.5px] font-black tracking-wider leading-none flex items-center justify-center cursor-pointer active:scale-92 transition-transform shadow-[0_4px_14px_rgba(0,0,0,0.7)]"
            >
              FIT
            </button>
          </div>
        )}
      </div>

      {/* BOTTOM DOCK: CONTEXT DRAWER + ROLE ACTION BAR */}
      <div className="flex flex-col gap-2">
        {hud.drawer && (
          <div
            data-testid="action-drawer"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto bg-[#0d1422]/97 border border-white/16 rounded-xl p-2 shadow-[0_-8px_24px_rgba(0,0,0,0.75)] flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[11.5px] font-extrabold text-slate-100 truncate">
                  {hud.drawer.title}
                </span>
                {hud.drawer.badge && (
                  <span
                    data-testid="drawer-synergy-badge"
                    className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/55 text-[9px] font-black text-amber-200 whitespace-nowrap shrink-0"
                  >
                    {hud.drawer.badge}
                  </span>
                )}
              </div>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Close Room Actions"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  if (isDrawerGuarded()) return;
                  onCloseDrawer();
                  e.currentTarget.blur();
                }}
                className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/18 text-slate-200 text-xs font-bold flex items-center justify-center cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {hud.drawer.layout === 'build5' ? (
              <div data-testid="build-picker-5" className="flex flex-col gap-1.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {hud.drawer.items.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      tabIndex={-1}
                      data-testid={`build-opt-${item.previewKind ?? item.id}`}
                      disabled={!item.enabled || !item.command}
                      onPointerEnter={() => onPreviewBuildKind(item.previewKind ?? null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onPreviewBuildKind(item.previewKind ?? null);
                      }}
                      onPointerLeave={() => onPreviewBuildKind(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        if (isDrawerGuarded()) return;
                        onPreviewBuildKind(null);
                        if (item.command && item.enabled) onDispatch(item.command);
                        e.currentTarget.blur();
                      }}
                      className={`flex flex-col justify-between gap-1 text-left px-2 py-1.5 rounded-lg border transition-transform min-h-[60px] ${
                        item.enabled && item.command
                          ? 'bg-slate-800/95 border-white/14 text-white cursor-pointer active:scale-95 hover:border-sky-400/60'
                          : 'bg-slate-900/72 border-white/8 text-slate-400 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        {renderStructureIcon(item.icon)}
                        <span className="text-[10.5px] font-black font-mono-num text-emerald-400">
                          {item.costLabel}
                        </span>
                      </div>
                      <div className="flex flex-col leading-tight">
                        <span className="text-[10.5px] font-extrabold text-slate-100 truncate">
                          {item.title}
                        </span>
                        <span className="text-[8.8px] text-slate-400 truncate">
                          {item.subtitle}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {hud.drawer.items.slice(3, 5).map((item) => {
                    const isOverclock = item.previewKind === 'overclock';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        tabIndex={-1}
                        data-testid={`build-opt-${item.previewKind ?? item.id}`}
                        disabled={!item.enabled || !item.command}
                        onPointerEnter={() => onPreviewBuildKind(item.previewKind ?? null)}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onPreviewBuildKind(item.previewKind ?? null);
                        }}
                        onPointerLeave={() => onPreviewBuildKind(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          if (isDrawerGuarded()) return;
                          onPreviewBuildKind(null);
                          if (item.command && item.enabled) onDispatch(item.command);
                          e.currentTarget.blur();
                        }}
                        className={`flex items-center gap-2 text-left px-2.5 py-1.5 rounded-lg border transition-transform min-h-[50px] ${
                          item.enabled && item.command
                            ? isOverclock
                              ? 'bg-amber-950/45 border-amber-400/45 text-amber-50 cursor-pointer active:scale-95 hover:border-amber-300'
                              : 'bg-slate-800/95 border-white/14 text-white cursor-pointer active:scale-95 hover:border-cyan-400/60'
                            : 'bg-slate-900/72 border-white/8 text-slate-400 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <div className="w-7 h-7 rounded-md bg-white/6 border border-white/10 flex items-center justify-center shrink-0">
                          {renderStructureIcon(item.icon)}
                        </div>
                        <div className="flex flex-col min-w-0 flex-1 leading-tight">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10.5px] font-extrabold truncate">
                              {item.title}
                            </span>
                            <span className="text-[10.5px] font-black font-mono-num text-emerald-400 shrink-0">
                              {item.costLabel}
                            </span>
                          </div>
                          <span className="text-[8.8px] text-slate-400 truncate mt-0.5">
                            {item.subtitle}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : hud.drawer.items.some((item) => item.id === 'repair-black-market') ? (
              (() => {
                const lv1Def = IN_MATCH_BM_LEVELS[0];
                const canBuildLv1 = Boolean(surv && surv.cash >= lv1Def.upgradeCost);
                return (
                  <div data-testid="build-black-market-lv1" className="flex flex-col gap-2">
                    <div className="px-2.5 py-2 rounded-lg bg-[#08151d] border border-emerald-500/35 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-extrabold text-white">
                          Build Black Market Lv.1
                        </div>
                        <div className="text-[9.5px] text-slate-300 leading-snug">
                          {lv1Def.unlockSummary}
                        </div>
                      </div>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="drawer-action-repair-black-market"
                        disabled={!canBuildLv1}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          if (isDrawerGuarded() || !canBuildLv1) return;
                          onBlackMarketUpgrade();
                          e.currentTarget.blur();
                        }}
                        className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold font-mono-num whitespace-nowrap transition-transform active:scale-95 ${
                          canBuildLv1
                            ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        BUILD · ${lv1Def.upgradeCost}
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-mono-num text-slate-400">
                      {IN_MATCH_BM_LEVELS.map((tier) => (
                        <div
                          key={tier.level}
                          className="rounded border border-white/10 bg-[#090f1d] px-1 py-1"
                        >
                          <div className="font-extrabold text-slate-200">LV.{tier.level}</div>
                          <div>${tier.upgradeCost}</div>
                          <div className="text-emerald-300">
                            {tier.emeraldCap}E@${tier.emeraldRate}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            ) : hud.drawer.layout === 'blackMarket' && hud.drawer.blackMarket ? (
              (() => {
                const bm = hud.drawer.blackMarket;
                const currentLevel = Math.max(1, Math.min(4, blackMarketState.level || 1));
                const levelDef = IN_MATCH_BM_LEVELS[currentLevel - 1];
                const nextLevelDef = currentLevel < 4 ? IN_MATCH_BM_LEVELS[currentLevel] : null;
                const canUpgradeMarket = Boolean(
                  nextLevelDef && bm.cash >= nextLevelDef.upgradeCost,
                );
                const exchanged = blackMarketState.emeraldsExchanged;
                const remainingCap = Math.max(0, levelDef.emeraldCap - exchanged);
                const canExchange = remainingCap > 0 && bm.emeralds >= 1;

                const canUseBait =
                  bm.baitCd <= 0 && bm.cash >= bm.baitCost && bm.rivals.length > 0;
                const canUsePowerCut =
                  bm.sabotageUnlocked &&
                  bm.powerCutCd <= 0 &&
                  bm.cash >= bm.powerCutCost &&
                  bm.rivals.length > 0;
                const canUseMimic =
                  bm.sabotageUnlocked &&
                  bm.mimicCrateCd <= 0 &&
                  !bm.mimicCrateActive &&
                  bm.emeralds >= bm.mimicCrateCost;
                const baitIsActive = bm.baitActiveRoomId !== null && bm.baitActiveTimer > 0;
                const showTargetPicker =
                  (sabotageTargetMode === 'bait' && bm.baitCd <= 0 && bm.rivals.length > 0) ||
                  (sabotageTargetMode === 'powerCut' &&
                    bm.sabotageUnlocked &&
                    bm.powerCutCd <= 0 &&
                    bm.rivals.length > 0);

                return (
                  <div
                    data-testid="black-market-panel"
                    className="flex flex-col gap-2 max-h-[54vh] overflow-y-auto pr-0.5"
                  >
                    {/* Level Progression Header + Upgrade Button */}
                    <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#091222] border border-white/12">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-white whitespace-nowrap">
                            Market LV.{currentLevel}/4
                          </span>
                          <div className="flex items-center gap-0.5" aria-hidden="true">
                            {[1, 2, 3, 4].map((pip) => (
                              <span
                                key={pip}
                                className={`w-3 h-1.5 rounded-xs ${
                                  pip <= currentLevel ? 'bg-emerald-400' : 'bg-slate-700'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="text-[9.5px] text-slate-400 truncate mt-0.5">
                          {nextLevelDef
                            ? `Next Lv.${nextLevelDef.level}: ${nextLevelDef.unlockSummary}`
                            : 'Max Tier Unlocked · Top-tier room defenses'}
                        </div>
                      </div>

                      {nextLevelDef ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          data-testid="bm-upgrade-level-btn"
                          disabled={!canUpgradeMarket}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            if (isDrawerGuarded() || !canUpgradeMarket) return;
                            onBlackMarketUpgrade();
                            e.currentTarget.blur();
                          }}
                          className={`shrink-0 min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold font-mono-num whitespace-nowrap transition-transform active:scale-95 ${
                            canUpgradeMarket
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          LV.{nextLevelDef.level} · ${nextLevelDef.upgradeCost}
                        </button>
                      ) : (
                        <span className="shrink-0 text-[10px] font-extrabold text-emerald-300 whitespace-nowrap">
                          MAX LV.4
                        </span>
                      )}
                    </div>

                    {/* Sub-Tab Switcher: MARKET | SABOTAGE */}
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#080d18] border border-white/10">
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="bm-tab-market"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setBmDrawerTab('market');
                          e.currentTarget.blur();
                        }}
                        className={`min-h-[32px] py-1 px-2 rounded-md text-[10.5px] font-extrabold tracking-wide whitespace-nowrap cursor-pointer ${
                          bmDrawerTab === 'market'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        EXCHANGE &amp; SHOP
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="bm-tab-sabotage"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setBmDrawerTab('sabotage');
                          e.currentTarget.blur();
                        }}
                        className={`min-h-[32px] py-1 px-2 rounded-md text-[10.5px] font-extrabold tracking-wide whitespace-nowrap cursor-pointer ${
                          bmDrawerTab === 'sabotage'
                            ? 'bg-rose-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        SABOTAGE TOOLS
                      </button>
                    </div>

                    {bmDrawerTab === 'market' ? (
                      <div className="flex flex-col gap-2">
                        {/* Emerald Exchange Row (Tier Capped) */}
                        <button
                          type="button"
                          tabIndex={-1}
                          data-testid="drawer-action-sell-emerald"
                          disabled={!canExchange}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            if (isDrawerGuarded() || !canExchange) return;
                            onBlackMarketExchangeEmerald();
                            e.currentTarget.blur();
                          }}
                          className={`flex items-center justify-between gap-2 text-left px-2.5 py-2 rounded-lg border transition-transform min-h-[44px] ${
                            canExchange
                              ? 'bg-[#07221b]/95 border-emerald-400/60 text-emerald-50 cursor-pointer active:scale-95 hover:border-emerald-300'
                              : 'bg-slate-900/70 border-white/10 text-slate-400 opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-extrabold leading-tight">
                              Exchange 1 Emerald → +${levelDef.emeraldRate}
                            </div>
                            <div className="text-[9.5px] text-emerald-200/80 font-mono-num">
                              Match Cap: {exchanged}/{levelDef.emeraldCap} used · Inventory:{' '}
                              {bm.emeralds}E
                            </div>
                          </div>
                          <span className="text-[10.5px] font-black font-mono-num text-emerald-300 shrink-0 whitespace-nowrap">
                            {remainingCap <= 0
                              ? 'CAP FULL'
                              : bm.emeralds < 1
                                ? 'NEED 1E'
                                : `+$${levelDef.emeraldRate}`}
                          </span>
                        </button>

                        {/* Dual-Currency Selector Toggle */}
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <span className="text-[10px] font-bold text-slate-300">
                            Black Market Gear (Dual-Currency)
                          </span>
                          <div
                            className="inline-flex items-center rounded-md bg-[#080d18] border border-white/12 p-0.5"
                            role="group"
                            aria-label="Purchase Currency"
                          >
                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="bm-currency-cash"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setBmPayCurrency('cash');
                                e.currentTarget.blur();
                              }}
                              className={`px-2 py-0.5 rounded text-[9.5px] font-extrabold whitespace-nowrap cursor-pointer ${
                                bmPayCurrency === 'cash'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              CASH $
                            </button>
                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="bm-currency-emerald"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setBmPayCurrency('emerald');
                                e.currentTarget.blur();
                              }}
                              className={`px-2 py-0.5 rounded text-[9.5px] font-extrabold whitespace-nowrap cursor-pointer ${
                                bmPayCurrency === 'emerald'
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              EMERALDS
                            </button>
                          </div>
                        </div>

                        {/* Tiered Black Market Items with Dual-Currency Buttons */}
                        <div className="flex flex-col gap-1.5">
                          {IN_MATCH_BM_ITEMS.map((item) => {
                            const unlocked = currentLevel >= item.minLevel;
                            const isDoorMax =
                              item.id === 'bm_door_boost' &&
                              Boolean(surv && surv.doorCost === null);
                            const isBedMax =
                              item.id === 'bm_bed_boost' &&
                              Boolean(surv && surv.bedCost === null);
                            const maxed = isDoorMax || isBedMax;
                            const canCash = unlocked && !maxed && bm.cash >= item.cashCost;
                            const canEmerald =
                              unlocked && !maxed && bm.emeralds >= item.emeraldCost;

                            return (
                              <div
                                key={item.id}
                                style={{
                                  borderColor: unlocked
                                    ? `${item.accent}44`
                                    : 'rgba(255,255,255,0.08)',
                                }}
                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border ${
                                  unlocked ? 'bg-[#0b1323]' : 'bg-[#080d17] opacity-65'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      style={{ color: unlocked ? item.accent : '#64748b' }}
                                      className="text-[9px] font-extrabold whitespace-nowrap"
                                    >
                                      LV.{item.minLevel}
                                    </span>
                                    <span className="text-[11px] font-extrabold text-white truncate">
                                      {item.name}
                                    </span>
                                  </div>
                                  <div className="text-[9.5px] text-slate-400 leading-tight truncate">
                                    {item.desc}
                                  </div>
                                </div>

                                {!unlocked ? (
                                  <span className="shrink-0 text-[9.5px] font-extrabold text-slate-500 whitespace-nowrap">
                                    REQ LV.{item.minLevel}
                                  </span>
                                ) : maxed ? (
                                  <span className="shrink-0 text-[9.5px] font-extrabold text-emerald-400 whitespace-nowrap">
                                    MAX
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      data-testid={`bm-buy-${item.id}-cash`}
                                      disabled={!canCash}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        if (isDrawerGuarded() || !canCash) return;
                                        onBlackMarketBuyItem(item.id, 'cash');
                                        e.currentTarget.blur();
                                      }}
                                      className={`min-h-[34px] px-2 py-1 rounded-md text-[10px] font-extrabold font-mono-num whitespace-nowrap transition-transform active:scale-95 ${
                                        canCash
                                          ? bmPayCurrency === 'cash'
                                            ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer ring-1 ring-sky-200/70'
                                            : 'bg-slate-800 hover:bg-slate-700 text-sky-200 border border-sky-400/40 cursor-pointer'
                                          : 'bg-slate-900 text-slate-600 cursor-not-allowed'
                                      }`}
                                    >
                                      ${item.cashCost}
                                    </button>
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      data-testid={`bm-buy-${item.id}-emerald`}
                                      disabled={!canEmerald}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        if (isDrawerGuarded() || !canEmerald) return;
                                        onBlackMarketBuyItem(item.id, 'emerald');
                                        e.currentTarget.blur();
                                      }}
                                      className={`min-h-[34px] px-2 py-1 rounded-md text-[10px] font-extrabold font-mono-num whitespace-nowrap transition-transform active:scale-95 ${
                                        canEmerald
                                          ? bmPayCurrency === 'emerald'
                                            ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer ring-1 ring-emerald-200/70'
                                            : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-400/40 cursor-pointer'
                                          : 'bg-slate-900 text-slate-600 cursor-not-allowed'
                                      }`}
                                    >
                                      {item.emeraldCost}E
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {!bm.sabotageUnlocked ? (
                          <button
                            type="button"
                            tabIndex={-1}
                            data-testid="blood-bait-orb-btn"
                            disabled={!canUseBait && sabotageTargetMode !== 'bait'}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              if (isDrawerGuarded()) return;
                              if (!canUseBait && sabotageTargetMode !== 'bait') return;
                              setSabotageTargetMode((prev) => (prev === 'bait' ? null : 'bait'));
                              e.currentTarget.blur();
                            }}
                            className={`flex flex-col justify-between gap-0.5 text-left px-2.5 py-2 rounded-lg border transition-transform min-h-[54px] ${
                              sabotageTargetMode === 'bait'
                                ? 'bg-rose-900/85 border-rose-300 text-white cursor-pointer active:scale-95'
                                : canUseBait
                                  ? 'bg-[#2c0814]/95 border-rose-500/70 text-rose-50 cursor-pointer active:scale-95 hover:border-rose-400'
                                  : 'bg-slate-900/72 border-white/10 text-slate-400 opacity-60 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 w-full">
                              <span className="text-[11px] font-black tracking-wide leading-tight truncate text-rose-100">
                                BLOOD BAIT ORB
                              </span>
                              <span className="text-[10.5px] font-black font-mono-num shrink-0 text-rose-300">
                                {bm.baitCd > 0 ? `${bm.baitCd}s` : `$${bm.baitCost}`}
                              </span>
                            </div>
                            <span className="text-[9px] text-rose-200/80 leading-tight truncate">
                              {bm.baitCd > 0
                                ? baitIsActive
                                  ? `Active (${bm.baitActiveTimer}s) • Recharging`
                                  : `Cooldown ${bm.baitCd}s`
                                : bm.rivals.length === 0
                                  ? 'No rival rooms alive'
                                  : sabotageTargetMode === 'bait'
                                    ? 'Tap a rival room below'
                                    : 'Lure Monster to rival room'}
                            </span>
                          </button>
                        ) : (
                          <div data-testid="sabotage-strip" className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="blood-bait-orb-btn"
                              disabled={!canUseBait && sabotageTargetMode !== 'bait'}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                if (isDrawerGuarded()) return;
                                if (!canUseBait && sabotageTargetMode !== 'bait') return;
                                setSabotageTargetMode((prev) => (prev === 'bait' ? null : 'bait'));
                                e.currentTarget.blur();
                              }}
                              className={`flex flex-col justify-between gap-0.5 text-left px-2 py-2 rounded-lg border transition-transform min-h-[56px] ${
                                sabotageTargetMode === 'bait'
                                  ? 'bg-rose-900/85 border-rose-300 text-white cursor-pointer active:scale-95'
                                  : canUseBait
                                    ? 'bg-[#2c0814]/95 border-rose-500/70 text-rose-50 cursor-pointer active:scale-95 hover:border-rose-400'
                                    : 'bg-slate-900/72 border-white/10 text-slate-400 opacity-60 cursor-not-allowed'
                              }`}
                            >
                              <span className="text-[9.5px] font-black tracking-wide leading-tight truncate text-rose-100">
                                BLOOD BAIT
                              </span>
                              <span className="text-[10px] font-black font-mono-num text-rose-300">
                                {bm.baitCd > 0 ? `${bm.baitCd}s` : `$${bm.baitCost}`}
                              </span>
                              <span className="text-[8px] text-rose-200/75 truncate">
                                {baitIsActive ? `ON ${bm.baitActiveTimer}s` : 'Lure Boss'}
                              </span>
                            </button>

                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="sabotage-power-cut-btn"
                              disabled={!canUsePowerCut && sabotageTargetMode !== 'powerCut'}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                if (isDrawerGuarded()) return;
                                if (!canUsePowerCut && sabotageTargetMode !== 'powerCut') return;
                                setSabotageTargetMode((prev) =>
                                  prev === 'powerCut' ? null : 'powerCut',
                                );
                                e.currentTarget.blur();
                              }}
                              className={`flex flex-col justify-between gap-0.5 text-left px-2 py-2 rounded-lg border transition-transform min-h-[56px] ${
                                sabotageTargetMode === 'powerCut'
                                  ? 'bg-cyan-900/85 border-cyan-300 text-white cursor-pointer active:scale-95'
                                  : canUsePowerCut
                                    ? 'bg-[#071f2e]/95 border-cyan-400/70 text-cyan-50 cursor-pointer active:scale-95 hover:border-cyan-300'
                                    : 'bg-slate-900/72 border-white/10 text-slate-400 opacity-60 cursor-not-allowed'
                              }`}
                            >
                              <span className="text-[9.5px] font-black tracking-wide leading-tight truncate text-cyan-100">
                                POWER CUT
                              </span>
                              <span className="text-[10px] font-black font-mono-num text-cyan-300">
                                {bm.powerCutCd > 0 ? `${bm.powerCutCd}s` : `$${bm.powerCutCost}`}
                              </span>
                              <span className="text-[8px] text-cyan-200/75 truncate">
                                {bm.powerCutDur}s Disable
                              </span>
                            </button>

                            <button
                              type="button"
                              tabIndex={-1}
                              data-testid="sabotage-mimic-btn"
                              disabled={!canUseMimic}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                if (isDrawerGuarded()) return;
                                if (!canUseMimic) return;
                                setSabotageTargetMode(null);
                                onDispatch({ type: 'sabotageMimicCrate' });
                                e.currentTarget.blur();
                              }}
                              className={`flex flex-col justify-between gap-0.5 text-left px-2 py-2 rounded-lg border transition-transform min-h-[56px] ${
                                bm.mimicCrateActive
                                  ? 'bg-amber-900/55 border-amber-400/75 text-amber-100 cursor-not-allowed'
                                  : canUseMimic
                                    ? 'bg-[#2a1905]/95 border-amber-400/75 text-amber-50 cursor-pointer active:scale-95 hover:border-amber-300'
                                    : 'bg-slate-900/72 border-white/10 text-slate-400 opacity-60 cursor-not-allowed'
                              }`}
                            >
                              <span className="text-[9.5px] font-black tracking-wide leading-tight truncate text-amber-100">
                                MIMIC
                              </span>
                              <span className="text-[10px] font-black font-mono-num text-amber-300">
                                {bm.mimicCrateActive
                                  ? 'ARMED'
                                  : bm.mimicCrateCd > 0
                                    ? `${bm.mimicCrateCd}s`
                                    : `${bm.mimicCrateCost}E`}
                              </span>
                              <span className="text-[8px] text-amber-200/75 truncate">
                                2s Stun Trap
                              </span>
                            </button>
                          </div>
                        )}

                        {showTargetPicker && (
                          <div
                            data-testid={
                              sabotageTargetMode === 'powerCut'
                                ? 'power-cut-targets'
                                : 'blood-bait-targets'
                            }
                            className={`flex flex-col gap-1 pt-1 border-t ${
                              sabotageTargetMode === 'powerCut'
                                ? 'border-cyan-500/35'
                                : 'border-rose-500/30'
                            }`}
                          >
                            <div className="flex items-center justify-between px-0.5">
                              <span
                                className={`text-[9.5px] font-black tracking-wider uppercase ${
                                  sabotageTargetMode === 'powerCut'
                                    ? 'text-cyan-300'
                                    : 'text-rose-300'
                                }`}
                              >
                                {sabotageTargetMode === 'powerCut'
                                  ? `Power Cut Target ($${bm.powerCutCost})`
                                  : `Blood Bait Target ($${bm.baitCost})`}
                              </span>
                              <button
                                type="button"
                                tabIndex={-1}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setSabotageTargetMode(null);
                                  e.currentTarget.blur();
                                }}
                                className="text-[9.5px] font-bold text-slate-300 hover:text-white px-1.5 py-0.5 rounded bg-white/8 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-1 gap-1.5">
                              {bm.rivals.map((rival) => {
                                const isCutMode = sabotageTargetMode === 'powerCut';
                                const enabled = isCutMode ? canUsePowerCut : canUseBait;
                                return (
                                  <button
                                    key={rival.roomId}
                                    type="button"
                                    tabIndex={-1}
                                    data-testid={
                                      isCutMode
                                        ? `power-cut-target-${rival.roomId}`
                                        : `blood-bait-target-${rival.roomId}`
                                    }
                                    disabled={!enabled}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      e.preventDefault();
                                      if (isDrawerGuarded() || !enabled) return;
                                      onDispatch(
                                        isCutMode
                                          ? { type: 'sabotagePowerCut', targetRoomId: rival.roomId }
                                          : { type: 'throwBloodBait', targetRoomId: rival.roomId },
                                      );
                                      setSabotageTargetMode(null);
                                      e.currentTarget.blur();
                                    }}
                                    className={`flex items-center justify-between gap-2 px-3 py-2 min-h-[42px] rounded-lg border text-left transition-transform ${
                                      enabled
                                        ? isCutMode
                                          ? 'bg-[#092436]/95 border-cyan-500/60 text-cyan-50 hover:border-cyan-300 cursor-pointer active:scale-97'
                                          : 'bg-[#380b19]/95 border-rose-500/60 text-rose-50 hover:border-rose-300 cursor-pointer active:scale-97'
                                        : 'bg-slate-900/70 border-white/10 text-slate-400 opacity-50 cursor-not-allowed'
                                    }`}
                                  >
                                    <span className="text-[11px] font-extrabold truncate">
                                      Target {rival.ownerName}&apos;s Room
                                    </span>
                                    <span
                                      className={`text-[9.5px] font-bold font-mono-num shrink-0 ${
                                        isCutMode ? 'text-cyan-200/90' : 'text-rose-200/90'
                                      }`}
                                    >
                                      {isCutMode
                                        ? (rival.powerCutT ?? 0) > 0
                                          ? `NO PWR ${rival.powerCutT}s`
                                          : rival.doorBroken
                                            ? 'BREACHED'
                                            : `Door L${rival.doorLv}`
                                        : rival.isBaited
                                          ? 'BAITED'
                                          : rival.doorBroken
                                            ? 'BREACHED'
                                            : `Door L${rival.doorLv}`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div
                className={`grid gap-2 ${
                  hud.drawer.items.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                }`}
              >
                {hud.drawer.items.map((item) => {
                  const isSell = item.tone === 'sell';
                  const isEmerald = item.tone === 'emerald';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      tabIndex={-1}
                      data-testid={isSell ? 'sell-slot-btn' : `drawer-action-${item.id}`}
                      disabled={!item.enabled || !item.command}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        if (isDrawerGuarded()) return;
                        if (item.command && item.enabled) onDispatch(item.command);
                        e.currentTarget.blur();
                      }}
                      className={`flex flex-col gap-0.5 text-left px-2.5 py-2 rounded-lg border transition-transform ${
                        item.enabled && item.command
                          ? isSell
                            ? 'bg-rose-950/65 border-rose-500/45 text-rose-100 cursor-pointer active:scale-95 hover:border-rose-400'
                            : isEmerald
                              ? 'bg-[#07221b]/95 border-emerald-400/55 text-emerald-50 cursor-pointer active:scale-95 hover:border-emerald-300'
                              : 'bg-slate-800/95 border-white/14 text-white cursor-pointer active:scale-95 hover:border-sky-400/50'
                          : 'bg-slate-900/70 border-white/8 text-slate-400 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <span className="text-[11.5px] font-extrabold leading-tight">{item.title}</span>
                      <span className="text-[9.5px] text-slate-400 leading-tight">
                        {item.subtitle}
                      </span>
                      <span
                        className={`text-[10.5px] font-extrabold font-mono-num mt-0.5 ${
                          isSell ? 'text-amber-300' : 'text-emerald-400'
                        }`}
                      >
                        {item.costLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ACTIVE COMBAT ACTIONS: THUMB-FRIENDLY DODGE + SHOTGUN TRIGGER (right-aligned above quick bar) */}
        {hud.playerRole === 'survivor' && surv && surv.alive && (
          <div className="pointer-events-none flex items-end justify-end gap-2">
            {showShotgunFire && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="shotgun-fire-btn"
                disabled={!canFireShotgun}
                onClick={(e) => {
                  onDispatch({ type: 'fireShotgun' });
                  e.currentTarget.blur();
                }}
                className={`pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-xl border-2 transition-transform shadow-[0_6px_18px_rgba(0,0,0,0.72)] ${
                  canFireShotgun && surv.perfectBuffT > 0
                    ? 'bg-[#0369a1] hover:bg-[#0284c7] border-sky-300 text-white cursor-pointer active:scale-95 shadow-[0_0_22px_rgba(56,189,248,0.72)]'
                    : canFireShotgun && (surv.monsterNearDoor || surv.zombieInRange)
                      ? 'bg-[#b91538] hover:bg-[#d61a43] border-amber-300 text-white cursor-pointer active:scale-95 shadow-[0_0_20px_rgba(245,158,11,0.55)]'
                      : canFireShotgun
                        ? 'bg-[#2a1708]/95 border-amber-400/75 text-amber-100 cursor-pointer active:scale-95'
                        : 'bg-[#090d16]/90 border-white/12 text-slate-400 opacity-70 cursor-not-allowed'
                }`}
              >
                <CrosshairIcon className="w-4 h-4 text-amber-300 shrink-0" />
                <div className="flex flex-col items-start leading-tight">
                  <span className="text-[10.5px] font-black tracking-wider whitespace-nowrap">
                    {surv.perfectBuffT > 0 ? 'COUNTER SHOT' : 'FIRE SHOTGUN'}
                  </span>
                  <span className="text-[9px] font-bold font-mono-num text-amber-200/90 whitespace-nowrap">
                    {surv.shotgunCd > 0
                      ? `RELOAD ${surv.shotgunCd.toFixed(1)}s`
                      : surv.perfectBuffT > 0
                        ? '+65% CRIT READY!'
                        : surv.zombieInRange
                          ? 'ZOMBIE IN RANGE!'
                          : surv.monsterNearDoor
                            ? 'IN RANGE!'
                            : 'AUTO / TAP'}
                  </span>
                </div>
              </button>
            )}

            {/* Ergonomic Circular Timed Dodge Button (i-frames + Perfect Dodge counter trigger) */}
            {(() => {
              const cd = surv.dodgeCd ?? 0;
              const maxCd = Math.max(0.1, surv.dodgeMaxCd || 1.8);
              const ready = cd <= 0.02;
              const pct = ready ? 1 : Math.max(0, 1 - cd / maxCd);
              const circ = 2 * Math.PI * 22;
              const threatPulse = ready && surv.incomingThreat;
              const counterActive = surv.perfectBuffT > 0;
              return (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="survivor-dodge-btn"
                  aria-label="Dodge Dash"
                  disabled={!ready}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (ready) onDispatch({ type: 'dodge' });
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.blur();
                  }}
                  className={`pointer-events-auto relative w-[54px] h-[54px] rounded-full border-2 flex flex-col items-center justify-center transition-transform shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.75)] ${
                    threatPulse
                      ? 'bg-[#0c4a6e] border-amber-300 text-white cursor-pointer active:scale-90 animate-pulse shadow-[0_0_24px_rgba(251,191,36,0.75)]'
                      : counterActive && ready
                        ? 'bg-[#075985] border-sky-300 text-white cursor-pointer active:scale-90 shadow-[0_0_20px_rgba(56,189,248,0.65)]'
                        : ready
                          ? 'bg-[#0b192c]/95 hover:bg-[#0e2642] border-sky-400/85 text-sky-100 cursor-pointer active:scale-90'
                          : 'bg-[#090d16]/88 border-white/15 text-slate-400 opacity-75 cursor-not-allowed'
                  }`}
                >
                  <svg
                    viewBox="0 0 50 50"
                    className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="25"
                      cy="25"
                      r="22"
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="3"
                    />
                    <circle
                      cx="25"
                      cy="25"
                      r="22"
                      fill="none"
                      stroke={threatPulse ? '#fde047' : counterActive ? '#38bdf8' : '#38bdf8'}
                      strokeWidth="3"
                      strokeDasharray={circ}
                      strokeDashoffset={circ * (1 - pct)}
                      strokeLinecap="round"
                    />
                  </svg>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`w-4 h-4 ${threatPulse ? 'text-amber-300' : 'text-sky-300'}`}
                    aria-hidden="true"
                  >
                    <path d="M5 12h11" />
                    <path d="M12 6l6 6-6 6" />
                    <path d="M3 8h4" />
                    <path d="M3 16h4" />
                  </svg>
                  <span className="text-[7.5px] font-black tracking-[0.08em] leading-none mt-0.5 font-mono-num">
                    {ready ? (threatPulse ? 'DODGE!' : 'DODGE') : `${cd.toFixed(1)}s`}
                  </span>
                </button>
              );
            })()}
          </div>
        )}

        {/* SURVIVOR QUICK BAR */}
        {hud.playerRole === 'survivor' && surv && (
          <div
            data-testid="survivor-bar"
            className={`pointer-events-auto grid ${
              showEmergencyRepair ? 'grid-cols-5 gap-1' : 'grid-cols-4 gap-1.5'
            }`}
          >
            <button
              type="button"
              tabIndex={-1}
              disabled={!canUpgradeDoor}
              onClick={(e) => {
                onDispatch({ type: 'buyOrUpgrade', target: 'door' });
                e.currentTarget.blur();
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border bg-[#090d16]/92 text-white transition-transform ${
                canUpgradeDoor
                  ? 'border-white/15 cursor-pointer active:scale-95 hover:border-sky-400/50'
                  : 'border-white/10 opacity-45 cursor-not-allowed'
              }`}
            >
              <DoorIcon className="w-4 h-4 text-sky-300" />
              <span className="text-[9px] font-extrabold tracking-wide whitespace-nowrap">
                DOOR L{surv.doorLv}
              </span>
              <span className="text-[9px] font-bold font-mono-num text-emerald-400">
                {surv.doorBroken ? 'BROKEN' : surv.doorCost !== null ? `$${surv.doorCost}` : 'MAX'}
              </span>
            </button>

            {showEmergencyRepair && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="repair-door-btn"
                disabled={!canEmergencyRepair}
                onClick={(e) => {
                  onDispatch({ type: 'emergencyRepair' });
                  e.currentTarget.blur();
                }}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border transition-transform ${
                  surv.repairActive
                    ? 'bg-emerald-950/95 border-emerald-400 text-emerald-200 shadow-[0_0_16px_rgba(74,222,128,0.45)]'
                    : canEmergencyRepair
                      ? 'bg-[#08261a]/95 border-emerald-400 text-emerald-100 shadow-[0_0_14px_rgba(74,222,128,0.4)] cursor-pointer active:scale-95'
                      : 'bg-[#090d16]/92 border-white/12 text-slate-400 opacity-65 cursor-not-allowed'
                }`}
              >
                <WrenchIcon className="w-4 h-4 text-emerald-400" />
                <span className="text-[9px] font-extrabold tracking-wide whitespace-nowrap">
                  REPAIR
                </span>
                <span className="text-[9px] font-bold font-mono-num text-emerald-300 whitespace-nowrap">
                  {surv.repairActive
                    ? '+30%'
                    : surv.repairCd > 0
                      ? `${surv.repairCd}s`
                      : 'FREE'}
                </span>
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              disabled={!canUpgradeBed}
              onClick={(e) => {
                onDispatch({ type: 'buyOrUpgrade', target: 'bed' });
                e.currentTarget.blur();
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border bg-[#090d16]/92 text-white transition-transform ${
                canUpgradeBed
                  ? 'border-white/15 cursor-pointer active:scale-95 hover:border-sky-400/50'
                  : 'border-white/10 opacity-45 cursor-not-allowed'
              }`}
            >
              <BedIcon className="w-4 h-4 text-amber-300" />
              <span className="text-[9.5px] font-extrabold tracking-wide whitespace-nowrap">
                BED L{surv.bedLv}
              </span>
              <span className="text-[9.5px] font-bold font-mono-num text-emerald-400">
                {surv.bedCost !== null ? `$${surv.bedCost}` : 'MAX'}
              </span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              disabled={!canUpgradeGun}
              onClick={(e) => {
                onDispatch({ type: 'buyOrUpgrade', target: 'gun' });
                e.currentTarget.blur();
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border bg-[#090d16]/92 text-white transition-transform ${
                canUpgradeGun
                  ? 'border-white/15 cursor-pointer active:scale-95 hover:border-amber-400/60'
                  : 'border-white/10 opacity-45 cursor-not-allowed'
              }`}
            >
              <CrosshairIcon className="w-4 h-4 text-amber-400" />
              <span className="text-[9.5px] font-extrabold tracking-wide whitespace-nowrap">
                {surv.gunLv > 0 ? `GUN L${surv.gunLv}` : 'SHOTGUN'}
              </span>
              <span className="text-[9.5px] font-bold font-mono-num text-emerald-400">
                {surv.gunCost !== null ? `$${surv.gunCost}` : 'MAX'}
              </span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              disabled={!canHunt}
              onClick={(e) => {
                onDispatch({ type: 'toggleHunt' });
                e.currentTarget.blur();
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border transition-transform ${
                surv.isHunting || (surv.inWoods && surv.roomId !== null)
                  ? surv.extractionPanic
                    ? 'bg-rose-600 border-amber-300 text-white shadow-[0_0_16px_rgba(244,63,94,0.7)] cursor-pointer active:scale-95'
                    : 'bg-sky-600 border-sky-300 text-white cursor-pointer active:scale-95'
                  : hud.phase === 'DAY' && surv.roomId !== null
                    ? 'bg-amber-500 border-amber-200 text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.65)] cursor-pointer active:scale-95'
                    : 'bg-[#090d16]/92 border-white/10 text-white opacity-45 cursor-not-allowed'
              }`}
            >
              {surv.isHunting || (surv.inWoods && surv.roomId !== null) ? (
                <HomeIcon className="w-4 h-4" />
              ) : (
                <SunIcon className="w-4 h-4" />
              )}
              <span className="text-[9.5px] font-extrabold tracking-wide whitespace-nowrap">
                {surv.isHunting || (surv.inWoods && surv.roomId !== null)
                  ? 'RETURN'
                  : hud.phase === 'DAY'
                    ? 'HUNT!'
                    : 'HUNT'}
              </span>
              <span
                className={`text-[9.5px] font-bold ${
                  surv.isHunting || (surv.inWoods && surv.roomId !== null)
                    ? 'text-sky-100'
                    : hud.phase === 'DAY' && surv.roomId !== null
                      ? 'text-slate-950'
                      : 'text-emerald-400'
                }`}
              >
                {surv.isHunting || (surv.inWoods && surv.roomId !== null)
                  ? 'GO SAFE'
                  : hud.phase === 'DAY'
                    ? 'ATTACK'
                    : 'AT DAWN'}
              </span>
            </button>
          </div>
        )}

        {/* MONSTER EVOLUTION 2-CARD OVERLAY (4s NON-PAUSING) */}
        {hud.mode === 'PLAYING' &&
          hud.playerRole === 'monster' &&
          !hud.monsterEvoOffer.resolved &&
          hud.monsterEvoOffer.options.length > 0 && (
            <div
              data-testid="monster-evo-overlay"
              className="pointer-events-auto rounded-xl border border-rose-500/70 bg-[#0c0814]/96 p-2 shadow-[0_10px_28px_rgba(0,0,0,0.85)] flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10.5px] font-black tracking-wider text-rose-200 uppercase">
                  MONSTER EVOLUTION • TIER {hud.monsterEvoOffer.tier ?? 1}
                </span>
                <span className="text-[10.5px] font-black font-mono-num text-amber-300">
                  {Math.max(0, hud.monsterEvoOffer.timer).toFixed(1)}s
                </span>
              </div>
              <div className="h-1 w-full bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-[width] duration-75"
                  style={{
                    width: `${Math.max(0, Math.min(100, (hud.monsterEvoOffer.timer / 4) * 100))}%`,
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {hud.monsterEvoOffer.options.map((evoId) => {
                  const meta = MONSTER_EVO_META[evoId];
                  return (
                    <button
                      key={evoId}
                      type="button"
                      tabIndex={-1}
                      data-testid={`monster-evo-opt-${evoId}`}
                      onClick={(e) => {
                        onDispatch({ type: 'selectMonsterEvo', evoId });
                        e.currentTarget.blur();
                      }}
                      className={`flex flex-col justify-between gap-1 text-left px-2.5 py-2 rounded-lg border cursor-pointer active:scale-96 transition-transform min-h-[64px] ${meta.border}`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span className="text-[10.5px] font-black tracking-wide text-white truncate">
                          {meta.name}
                        </span>
                      </div>
                      <span className={`text-[8px] font-black tracking-wider uppercase ${meta.badge}`}>
                        {meta.tag}
                      </span>
                      <span className="text-[9px] text-slate-200/90 leading-snug">
                        {meta.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* MONSTER SKILL BAR */}
        {hud.playerRole === 'monster' && mons && (() => {
          const hasPhantom = mons.evolutions.includes('phantom_step');
          const skillCircleSize = hasPhantom ? 'w-[39px] h-[39px]' : 'w-[44px] h-[44px]';
          const clawCircleSize = hasPhantom ? 'w-[46px] h-[46px]' : 'w-[52px] h-[52px]';
          return (
            <div
              data-testid="monster-bar"
              className="pointer-events-none flex items-end justify-between gap-1"
            >
              <div
                className={`pointer-events-auto bg-[#090d16]/92 border border-rose-500/35 rounded-xl px-1.5 py-1.5 shrink-0 ${
                  hasPhantom ? 'w-[60px]' : 'w-[76px]'
                }`}
              >
                <div className="flex items-center justify-between text-[8.5px] font-extrabold font-mono-num text-rose-300 mb-0.5">
                  <span>LV.{mons.lv}</span>
                  {mons.evolutionStage > 0 ? (
                    <span className="text-[7.5px] font-black text-rose-400">E{mons.evolutionStage}</span>
                  ) : (
                    <span>{mons.isMaxLv ? 'MAX' : `${mons.xp}/${mons.nextXp}`}</span>
                  )}
                </div>
                <div className="h-1.5 bg-white/12 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-[width] duration-150"
                    style={{
                      width: mons.isMaxLv
                        ? '100%'
                        : `${Math.min(100, (mons.xp / Math.max(1, mons.nextXp)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className={`pointer-events-auto flex items-center ${hasPhantom ? 'gap-1' : 'gap-1.5'}`}>
                {(
                  [
                    { key: 'roar', label: 'ROAR', icon: <RoarIcon className="w-3.5 h-3.5" /> },
                    { key: 'frenzy', label: 'FRENZY', icon: <FrenzyIcon className="w-3.5 h-3.5" /> },
                    { key: 'dash', label: 'DASH', icon: <DashIcon className="w-3.5 h-3.5" /> },
                  ] as Array<{ key: MonsterSkillKey; label: string; icon: React.ReactNode }>
                ).map((sk) => {
                  const state = mons.skills[sk.key];
                  const locked = hud.phase === 'PREP';
                  const onCd = locked || state.cd > 0;
                  const isActive = state.act > 0;
                  return (
                    <button
                      key={sk.key}
                      type="button"
                      tabIndex={-1}
                      aria-label={`${sk.label} skill`}
                      onClick={(e) => {
                        onDispatch({ type: 'useSkill', skill: sk.key });
                        e.currentTarget.blur();
                      }}
                      className={`relative ${skillCircleSize} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 text-white overflow-hidden cursor-pointer active:scale-92 transition-transform shadow-[0_5px_14px_rgba(0,0,0,0.68)] ${
                        isActive
                          ? 'bg-amber-700 border-amber-300'
                          : 'bg-[#182235] border-white/25 hover:border-rose-400/70'
                      }`}
                    >
                      {sk.icon}
                      <span className="text-[6.5px] font-black tracking-wider leading-none">
                        {sk.label}
                      </span>
                      {onCd && (
                        <div className="absolute inset-0 bg-[#04070f]/82 flex items-center justify-center text-[10.5px] font-black font-mono-num text-rose-200 pointer-events-none">
                          {locked ? 'LOCK' : state.cd}
                        </div>
                      )}
                    </button>
                  );
                })}

                {(() => {
                  const locked = hud.phase === 'PREP';
                  const isActive = mons.blackoutT > 0;
                  const cdSecs = Math.ceil(mons.blackoutCd);
                  const showCdOverlay = !isActive && (locked || cdSecs > 0);
                  return (
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="monster-blackout-btn"
                      aria-label="Blackout Shroud skill"
                      onClick={(e) => {
                        onDispatch({ type: 'monsterBlackout' });
                        e.currentTarget.blur();
                      }}
                      className={`relative ${skillCircleSize} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 text-white overflow-hidden cursor-pointer active:scale-92 transition-transform shadow-[0_5px_14px_rgba(0,0,0,0.68)] ${
                        isActive
                          ? 'bg-purple-800 border-purple-300 shadow-[0_0_16px_rgba(168,85,247,0.7)]'
                          : 'bg-[#1c1330] border-purple-400/70 hover:border-purple-300'
                      }`}
                    >
                      <span className="text-[10.5px] font-black leading-none text-purple-200" aria-hidden="true">
                        {isActive ? `${Math.ceil(mons.blackoutT)}s` : '◐'}
                      </span>
                      <span className="text-[6px] font-black tracking-tight leading-none">
                        BLACKOUT
                      </span>
                      {showCdOverlay && (
                        <div className="absolute inset-0 bg-[#04070f]/84 flex items-center justify-center text-[10.5px] font-black font-mono-num text-purple-200 pointer-events-none">
                          {locked ? 'LOCK' : `${cdSecs}s`}
                        </div>
                      )}
                    </button>
                  );
                })()}

                {hasPhantom && (() => {
                  const locked = hud.phase === 'PREP';
                  const isActive = mons.phantomStepT > 0;
                  const cdSecs = Math.ceil(mons.phantomStepCd);
                  const showCdOverlay = !isActive && (locked || cdSecs > 0);
                  return (
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="monster-phantom-btn"
                      aria-label="Phantom Step skill"
                      onClick={(e) => {
                        onDispatch({ type: 'monsterPhantomStep' });
                        e.currentTarget.blur();
                      }}
                      className={`relative ${skillCircleSize} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 text-white overflow-hidden cursor-pointer active:scale-92 transition-transform shadow-[0_5px_14px_rgba(0,0,0,0.68)] ${
                        isActive
                          ? 'bg-cyan-800 border-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.75)]'
                          : 'bg-[#08222e] border-cyan-400/75 hover:border-cyan-300'
                      }`}
                    >
                      <span className="text-[10.5px] font-black leading-none text-cyan-200" aria-hidden="true">
                        {isActive ? `${Math.ceil(mons.phantomStepT)}s` : '◈'}
                      </span>
                      <span className="text-[6px] font-black tracking-tight leading-none">
                        PHANTOM
                      </span>
                      {showCdOverlay && (
                        <div className="absolute inset-0 bg-[#04070f]/84 flex items-center justify-center text-[10.5px] font-black font-mono-num text-cyan-200 pointer-events-none">
                          {locked ? 'LOCK' : `${cdSecs}s`}
                        </div>
                      )}
                    </button>
                  );
                })()}

                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Claw Attack"
                  onClick={(e) => {
                    onDispatch({ type: 'attack' });
                    e.currentTarget.blur();
                  }}
                  className={`relative ${clawCircleSize} rounded-full border-2 border-rose-400 bg-[#b91538] hover:bg-[#d61a43] text-white flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-92 transition-transform shadow-[0_6px_18px_rgba(225,29,72,0.5)]`}
                >
                  <ClawIcon className="w-5 h-5" />
                  <span className="text-[7px] font-black tracking-wider leading-none">CLAW</span>
                </button>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
