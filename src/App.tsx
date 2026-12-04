import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ContractModal } from './components/ContractModal';
import {
  GameHud,
  IN_MATCH_BM_ITEMS,
  IN_MATCH_BM_LEVELS,
  type BlackMarketCurrency,
  type InMatchBlackMarketItemId,
  type InMatchBlackMarketState,
} from './components/GameHud';
import { MatchmakingScreen } from './components/MatchmakingScreen';
import { EndScreen, PauseModal } from './components/Modals';
import { TitleScreen } from './components/TitleScreen';
import { Config } from './game/config';
import { CONTRACT_RARITIES, getContractById } from './game/cursedContracts';
import { GameEngine } from './game/engine';
import { GameRuntime } from './game/runtime';
import type {
  BannerTone,
  Building,
  BuildingKind,
  EventFeedTone,
  GameCommand,
  HudSnapshot,
  MatchEndResult,
  MutationTrait,
  Role,
  Room,
  RosterEntry,
} from './game/types';
import { KingOfNightBlackoutOverlay, MonsterMatchHUD } from './monster/MonsterMatchHUD';
import { accountStorageService } from './services/accountStorage';

type ScreenState = 'TITLE' | 'MATCHMAKING' | 'PLAYING' | 'PAUSED' | 'ENDED';

const MAX_EMERALD_STAKE = 10;

const INITIAL_BM_STATE: InMatchBlackMarketState = {
  level: 0,
  emeraldsExchanged: 0,
};

interface MatchErrorBoundaryProps {
  onReturnToTitle: () => void;
  children: React.ReactNode;
}

interface MatchErrorBoundaryState {
  error: Error | null;
}

class MatchErrorBoundary extends React.Component<
  MatchErrorBoundaryProps,
  MatchErrorBoundaryState
> {
  state: MatchErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): MatchErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[MatchErrorBoundary]', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="pointer-events-auto absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-5 text-center text-slate-100">
          <div className="w-full max-w-sm rounded-xl border border-rose-500/60 bg-slate-900 p-4 shadow-2xl">
            <h2 className="text-sm font-black uppercase tracking-wider text-rose-400">
              Match Runtime Error Caught
            </h2>
            <p className="mt-2 break-words rounded bg-black/60 p-2.5 font-mono text-xs text-amber-300">
              {this.state.error.message || String(this.state.error)}
            </p>
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="rounded-lg border border-emerald-500/50 bg-emerald-950/80 px-3 py-1.5 text-xs font-bold text-emerald-300"
              >
                Resume View
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  this.props.onReturnToTitle();
                }}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200"
              >
                Back to Menu
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function createRoomBuilding(
  kind: BuildingKind,
  lv: number,
  mutation: MutationTrait | null = null,
): Building {
  return {
    kind,
    lv,
    cd: 0,
    stun: 0,
    angle: 0,
    printT: 0,
    recoil: 0,
    buildAnim: 1,
    pulseAnim: 0,
    muzzleT: 0,
    beamT: 0,
    beamTx: 0,
    beamTy: 0,
    mutation,
    voltHits: 0,
  };
}

function placeOrUpgradeRoomBuilding(
  rm: Room,
  kind: BuildingKind,
  minTargetLv: number,
  maxLv: number,
  mutation: MutationTrait | null = null,
): boolean {
  const emptySlot = rm.slots.find((slot) => slot.building === null);
  if (emptySlot) {
    emptySlot.building = createRoomBuilding(kind, Math.min(maxLv, minTargetLv), mutation);
    return true;
  }

  let candidate: Building | null = null;
  for (const slot of rm.slots) {
    const b = slot.building;
    if (!b || b.kind !== kind) continue;
    const needsUpgrade = b.lv < maxLv || (mutation !== null && b.mutation !== mutation);
    if (!needsUpgrade) continue;
    if (!candidate || b.lv < candidate.lv) {
      candidate = b;
    }
  }

  if (!candidate) return false;
  candidate.lv = Math.min(maxLv, Math.max(candidate.lv + 1, minTargetLv));
  candidate.buildAnim = 1;
  candidate.stun = 0;
  if (mutation !== null) {
    candidate.mutation = mutation;
  }
  return true;
}

function getInitialQueryConfig(): { autostart: boolean; role: Role; startPhase?: 'PREP' | 'NIGHT' } {
  if (typeof window === 'undefined') return { autostart: false, role: 'survivor' };
  const params = new URLSearchParams(window.location.search);
  const roleParam = params.get('role');
  const phaseParam = params.get('phase');
  return {
    autostart: params.get('autostart') === '1',
    role: roleParam === 'monster' ? 'monster' : 'survivor',
    startPhase: phaseParam === 'night' ? 'NIGHT' : undefined,
  };
}

export default function App() {
  const initialQuery = useRef(getInitialQueryConfig());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<GameRuntime | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const eventFeedTimerRef = useRef<number | null>(null);
  const mmTimersRef = useRef<number[]>([]);
  const mmRafRef = useRef<number | null>(null);
  const stakedEmeraldsRef = useRef<number>(0);
  const appliedRoomUpgradesRef = useRef<boolean>(false);
  const bmStateRef = useRef<InMatchBlackMarketState>(INITIAL_BM_STATE);

  const [screen, setScreen] = useState<ScreenState>('TITLE');
  const [selectedRole, setSelectedRole] = useState<Role>(initialQuery.current.role);
  const [muted, setMuted] = useState(false);
  const [scoutActive, setScoutActive] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: BannerTone } | null>(null);
  const [eventFeed, setEventFeed] = useState<{ text: string; tone: EventFeedTone } | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [endResult, setEndResult] = useState<MatchEndResult | null>(null);
  const [bmState, setBmState] = useState<InMatchBlackMarketState>(INITIAL_BM_STATE);

  // Pre-Match Emerald Stake Modal state (Survivor role)
  const [stakeModalOpen, setStakeModalOpen] = useState(false);
  const [stakeAmount, setStakeAmount] = useState(0);
  const [menuEmeraldBalance, setMenuEmeraldBalance] = useState(0);

  // Matchmaking UI state (transient lobby only)
  const [mmRoster, setMmRoster] = useState<RosterEntry[]>([]);
  const [mmFilledIds, setMmFilledIds] = useState<Set<string>>(new Set());
  const [mmProgress, setMmProgress] = useState(0);

  const updateBmState = useCallback((next: InMatchBlackMarketState) => {
    bmStateRef.current = next;
    setBmState(next);
  }, []);

  const showBanner = useCallback((text: string, tone: BannerTone) => {
    setBanner({ text, tone });
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setBanner(null);
      bannerTimerRef.current = null;
    }, 2600);
  }, []);

  const showEventFeed = useCallback((text: string, tone: EventFeedTone) => {
    setEventFeed({ text, tone });
    if (eventFeedTimerRef.current !== null) {
      window.clearTimeout(eventFeedTimerRef.current);
    }
    eventFeedTimerRef.current = window.setTimeout(() => {
      setEventFeed(null);
      eventFeedTimerRef.current = null;
    }, 2500);
  }, []);

  const clearMatchmakingTimers = useCallback(() => {
    for (const id of mmTimersRef.current) window.clearTimeout(id);
    mmTimersRef.current = [];
    if (mmRafRef.current !== null) {
      cancelAnimationFrame(mmRafRef.current);
      mmRafRef.current = null;
    }
  }, []);

  // Mirror state machine to document.body.dataset.state for accessibility & testing
  useEffect(() => {
    const map: Record<ScreenState, string> = {
      TITLE: 'title',
      MATCHMAKING: 'matchmaking',
      PLAYING: 'playing',
      PAUSED: 'paused',
      ENDED: 'gameover',
    };
    document.body.dataset.state = map[screen];
  }, [screen]);

  // Mount isolated 60fps GameRuntime ONCE — React HUD state updates NEVER recreate the canvas loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const runtime = new GameRuntime(canvas, {
      onHudUpdate: (snapshot) => {
        // Apply persistent menu room starting upgrades (Bed / Door up to Lv.5) when Survivor claims a room
        if (
          snapshot.mode === 'PLAYING' &&
          snapshot.playerRole === 'survivor' &&
          snapshot.survivor &&
          snapshot.survivor.roomId !== null &&
          !appliedRoomUpgradesRef.current
        ) {
          const engine = runtimeRef.current?.engine;
          const rm = engine?.rooms[snapshot.survivor.roomId];
          if (engine && rm) {
            appliedRoomUpgradesRef.current = true;
            const upgrades = accountStorageService.getProfile().roomUpgrades;
            const targetBedLv = Math.max(
              0,
              Math.min(4, Config.BEDS.length - 1, Math.floor(upgrades.bed) - 1),
            );
            const targetDoorLv = Math.max(
              0,
              Math.min(4, Config.DOORS.length - 1, Math.floor(upgrades.door) - 1),
            );
            const appliedLabels: string[] = [];

            if (targetBedLv > rm.bedLv) {
              rm.bedLv = targetBedLv;
              appliedLabels.push(`Bed Lv.${targetBedLv + 1}`);
            }
            if (targetDoorLv > rm.doorLv) {
              const activeContract = engine.contractOffer.activeId
                ? getContractById(engine.contractOffer.activeId)
                : null;
              const doorHpMult = activeContract?.modifiers.doorHpMult ?? 1;
              rm.doorLv = targetDoorLv;
              const nextMaxHp = Math.max(
                60,
                Math.round(Config.DOORS[targetDoorLv].hp * doorHpMult),
              );
              rm.doorMaxHp = nextMaxHp;
              rm.doorHp = nextMaxHp;
              rm.doorBroken = false;
              appliedLabels.push(`Door Lv.${targetDoorLv + 1}`);
            }

            if (appliedLabels.length > 0) {
              showEventFeed(`STARTING UPGRADES: ${appliedLabels.join(' · ')}`, 'info');
              runtimeRef.current?.emitHudNow();
            }
          }
        }

        // Keep bmState level synced if room's Black Market was repaired externally
        if (snapshot.mode === 'PLAYING' && snapshot.survivor && snapshot.survivor.roomId !== null) {
          const rm = runtimeRef.current?.engine.rooms[snapshot.survivor.roomId];
          if (rm?.blackMarketRepaired && bmStateRef.current.level === 0) {
            updateBmState({ ...bmStateRef.current, level: 1 });
          }
        }

        setHud(snapshot);
      },
      onBanner: (text, tone) => showBanner(text, tone),
      onEventFeed: (text, tone) => showEventFeed(text, tone),
      onScoutChange: (active) => setScoutActive(active),
      onMatchEnd: (result) => {
        const playerSurv = runtimeRef.current?.engine.getPlayerSurvivor();
        const matchEmeralds =
          result.role === 'survivor' ? Math.max(0, Math.floor(playerSurv?.emeralds ?? 0)) : 0;
        stakedEmeraldsRef.current = 0;
        // Persists rewards & banks remaining staked/looted Emeralds ONLY on Victory (lost on Defeat)
        accountStorageService.recordMatchResult(result, { matchEmeralds });
        setEndResult(result);
        setScreen('ENDED');
      },
      onPauseChange: (paused) => {
        setScreen((prev) => {
          if (paused && prev === 'PLAYING') return 'PAUSED';
          if (!paused && prev === 'PAUSED') return 'PLAYING';
          return prev;
        });
      },
    });
    runtimeRef.current = runtime;

    if (initialQuery.current.autostart) {
      const { role, startPhase } = initialQuery.current;
      appliedRoomUpgradesRef.current = false;
      updateBmState(INITIAL_BM_STATE);
      setScreen('PLAYING');
      runtime.startMatch(role, undefined, startPhase);
    }

    return () => {
      clearMatchmakingTimers();
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      if (eventFeedTimerRef.current !== null) {
        window.clearTimeout(eventFeedTimerRef.current);
      }
      runtime.destroy();
      runtimeRef.current = null;
    };
  }, [clearMatchmakingTimers, showBanner, showEventFeed, updateBmState]);

  const startInstantMatch = useCallback(
    (role: Role, roster?: RosterEntry[]) => {
      clearMatchmakingTimers();
      appliedRoomUpgradesRef.current = false;
      updateBmState(INITIAL_BM_STATE);
      setEndResult(null);
      setEventFeed(null);
      setScreen('PLAYING');
      runtimeRef.current?.startMatch(role, roster);

      const staked = role === 'survivor' ? stakedEmeraldsRef.current : 0;
      stakedEmeraldsRef.current = 0;
      if (staked > 0 && runtimeRef.current) {
        const player = runtimeRef.current.engine.getPlayerSurvivor();
        if (player) {
          player.emeralds += staked;
          runtimeRef.current.emitHudNow();
          showEventFeed(`STAKED ${staked} EMERALD${staked === 1 ? '' : 'S'} · WIN TO EXTRACT`, 'info');
        }
      }
    },
    [clearMatchmakingTimers, showEventFeed, updateBmState],
  );

  const startMatchmaking = useCallback(
    (role: Role) => {
      const runtime = runtimeRef.current;
      if (!runtime) return;
      clearMatchmakingTimers();
      runtime.playClick();
      runtime.setModeMatchmaking();

      const roster = GameEngine.buildRoster(role);
      const playerEntry = roster.find((r) => r.isPlayer);
      setMmRoster(roster);
      setMmFilledIds(new Set(playerEntry ? [playerEntry.id] : []));
      setMmProgress(0);
      setEndResult(null);
      setScreen('MATCHMAKING');

      const totalMs = Config.MATCHMAKING_TIME * 1000;
      const t0 = performance.now();

      roster.forEach((entry, idx) => {
        if (entry.isPlayer) return;
        const tid = window.setTimeout(() => {
          setMmFilledIds((prev) => {
            const next = new Set(prev);
            next.add(entry.id);
            return next;
          });
          runtimeRef.current?.playClick();
        }, 450 + idx * 540);
        mmTimersRef.current.push(tid);
      });

      const tick = () => {
        const pct = Math.min(100, ((performance.now() - t0) / totalMs) * 100);
        setMmProgress(pct);
        if (pct < 100) {
          mmRafRef.current = requestAnimationFrame(tick);
        } else {
          mmRafRef.current = null;
          startInstantMatch(role, roster);
        }
      };
      mmRafRef.current = requestAnimationFrame(tick);
    },
    [clearMatchmakingTimers, startInstantMatch],
  );

  const requestStartMatch = useCallback(
    (role: Role) => {
      if (role === 'survivor') {
        const profile = accountStorageService.getProfile();
        runtimeRef.current?.playClick();
        setMenuEmeraldBalance(profile.emeralds);
        setStakeAmount(0);
        setStakeModalOpen(true);
        return;
      }
      stakedEmeraldsRef.current = 0;
      startMatchmaking(role);
    },
    [startMatchmaking],
  );

  const handleConfirmStakeAndStart = useCallback(() => {
    const profile = accountStorageService.getProfile();
    const maxAllowed = Math.min(MAX_EMERALD_STAKE, profile.emeralds);
    const confirmedStake = Math.max(0, Math.min(maxAllowed, Math.floor(stakeAmount)));

    if (confirmedStake > 0) {
      accountStorageService.saveProfile({
        ...profile,
        emeralds: profile.emeralds - confirmedStake,
      });
    }
    stakedEmeraldsRef.current = confirmedStake;
    setStakeModalOpen(false);
    startMatchmaking('survivor');
  }, [stakeAmount, startMatchmaking]);

  const handleCancelStakeModal = useCallback(() => {
    runtimeRef.current?.playClick();
    setStakeModalOpen(false);
  }, []);

  // Keyboard shortcuts: Enter/Space on Title opens stake/starts match, Escape closes stake modal, M toggles mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        const nextMuted = runtimeRef.current?.toggleMute() ?? false;
        setMuted(nextMuted);
        return;
      }
      if (stakeModalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          handleCancelStakeModal();
        } else if (e.code === 'Enter') {
          e.preventDefault();
          handleConfirmStakeAndStart();
        }
        return;
      }
      if (screen === 'TITLE' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        requestStartMatch(selectedRole);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCancelStakeModal,
    handleConfirmStakeAndStart,
    requestStartMatch,
    screen,
    selectedRole,
    stakeModalOpen,
  ]);

  const handleSelectRole = useCallback((role: Role) => {
    runtimeRef.current?.playClick();
    setSelectedRole(role);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = runtimeRef.current?.toggleMute() ?? false;
    setMuted(nextMuted);
  }, []);

  const handleTogglePause = useCallback(() => {
    runtimeRef.current?.togglePause();
  }, []);

  const handleResume = useCallback(() => {
    runtimeRef.current?.resume();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    clearMatchmakingTimers();
    stakedEmeraldsRef.current = 0;
    appliedRoomUpgradesRef.current = false;
    updateBmState(INITIAL_BM_STATE);
    setStakeModalOpen(false);
    setBanner(null);
    setEventFeed(null);
    setEndResult(null);
    setHud(null);
    setScreen('TITLE');
    runtimeRef.current?.setModeTitle();
  }, [clearMatchmakingTimers, updateBmState]);

  const handleDispatch = useCallback((cmd: GameCommand) => {
    runtimeRef.current?.dispatchPlayer(cmd);
  }, []);

  const handleSelectContract = useCallback((contractId: string | null) => {
    runtimeRef.current?.dispatchPlayer({ type: 'selectContract', contractId });
  }, []);

  const handleCloseDrawer = useCallback(() => {
    runtimeRef.current?.closeDrawer();
  }, []);

  const handlePreviewBuildKind = useCallback((kind: BuildingKind | null) => {
    runtimeRef.current?.setPreviewBuildKind(kind);
  }, []);

  const handleToggleScout = useCallback(() => {
    runtimeRef.current?.toggleScoutMode();
  }, []);

  const handleScoutZoomIn = useCallback(() => {
    runtimeRef.current?.zoomScoutBy(0.2);
  }, []);

  const handleScoutZoomOut = useCallback(() => {
    runtimeRef.current?.zoomScoutBy(-0.2);
  }, []);

  const handleScoutFit = useCallback(() => {
    runtimeRef.current?.fitScoutOverview();
  }, []);

  const handleEyeDrag = useCallback((dragging: boolean, normDx = 0, normDy = 0) => {
    runtimeRef.current?.setEyeDrag(dragging, normDx, normDy);
  }, []);

  const handleAttachMinimap = useCallback((canvas: HTMLCanvasElement | null) => {
    runtimeRef.current?.attachMinimap(canvas);
  }, []);

  const handleJumpMinimap = useCallback((nx: number, ny: number) => {
    runtimeRef.current?.jumpToMinimap(nx, ny);
  }, []);

  // ── 4-Level In-Match Black Market Progression & Dual-Currency Shop Handlers ──
  const handleBlackMarketUpgrade = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const engine = runtime.engine;
    const s = engine.getPlayerSurvivor();
    if (!s || !s.alive || s.roomId === null) return;
    const rm = engine.rooms[s.roomId];
    if (!rm || rm.ownerId !== s.id) return;

    const currentLv = rm.blackMarketRepaired ? Math.max(1, bmStateRef.current.level) : 0;
    if (currentLv >= IN_MATCH_BM_LEVELS.length) return;
    const nextDef = IN_MATCH_BM_LEVELS[currentLv];

    if (s.cash < nextDef.upgradeCost) {
      runtime.playClick();
      showEventFeed(`NEED $${nextDef.upgradeCost} FOR BLACK MARKET LV.${nextDef.level}`, 'warn');
      return;
    }

    s.cash -= nextDef.upgradeCost;
    rm.blackMarketRepaired = true;
    updateBmState({
      level: nextDef.level,
      emeraldsExchanged: bmStateRef.current.emeraldsExchanged,
    });

    engine.audio.play('build');
    engine.shockwaves.push({
      x: rm.blackMarketPos.x,
      y: rm.blackMarketPos.y,
      r: 12,
      maxR: 62,
      col: nextDef.level >= 3 ? '#f59e0b' : '#10b981',
      a: 0.9,
    });
    runtime.emitHudNow();
    showEventFeed(
      `BLACK MARKET LV.${nextDef.level} · CAP ${nextDef.emeraldCap}E @ $${nextDef.emeraldRate}`,
      'info',
    );
  }, [showEventFeed, updateBmState]);

  const handleBlackMarketExchangeEmerald = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const engine = runtime.engine;
    const s = engine.getPlayerSurvivor();
    if (!s || !s.alive || s.roomId === null) return;
    const rm = engine.rooms[s.roomId];
    if (!rm || rm.ownerId !== s.id || !rm.blackMarketRepaired) return;

    const currentLv = Math.max(1, bmStateRef.current.level);
    const levelDef =
      IN_MATCH_BM_LEVELS[Math.min(IN_MATCH_BM_LEVELS.length - 1, currentLv - 1)];

    if (bmStateRef.current.emeraldsExchanged >= levelDef.emeraldCap) {
      runtime.playClick();
      showEventFeed(
        `EXCHANGE CAP REACHED (${levelDef.emeraldCap}/${levelDef.emeraldCap}) · UPGRADE MARKET`,
        'warn',
      );
      return;
    }
    if (s.emeralds < 1) {
      runtime.playClick();
      showEventFeed('NO EMERALDS IN INVENTORY', 'warn');
      return;
    }

    s.emeralds -= 1;
    s.cash += levelDef.emeraldRate;
    engine.stats.cash += levelDef.emeraldRate;

    const nextCount = bmStateRef.current.emeraldsExchanged + 1;
    updateBmState({
      level: currentLv,
      emeraldsExchanged: nextCount,
    });

    engine.audio.play('cash');
    engine.shockwaves.push({
      x: rm.blackMarketPos.x,
      y: rm.blackMarketPos.y,
      r: 10,
      maxR: 52,
      col: '#34d399',
      a: 0.9,
    });
    runtime.emitHudNow();
    showEventFeed(
      `EXCHANGED 1E → +$${levelDef.emeraldRate} (${nextCount}/${levelDef.emeraldCap})`,
      'info',
    );
  }, [showEventFeed, updateBmState]);

  const handleBlackMarketBuyItem = useCallback(
    (itemId: InMatchBlackMarketItemId, currency: BlackMarketCurrency) => {
      const runtime = runtimeRef.current;
      if (!runtime) return;
      const engine = runtime.engine;
      const s = engine.getPlayerSurvivor();
      if (!s || !s.alive || s.roomId === null) return;
      const rm = engine.rooms[s.roomId];
      if (!rm || rm.ownerId !== s.id || !rm.blackMarketRepaired) return;

      const item = IN_MATCH_BM_ITEMS.find((entry) => entry.id === itemId);
      if (!item) return;

      const currentLv = Math.max(1, bmStateRef.current.level);
      if (currentLv < item.minLevel) {
        runtime.playClick();
        showEventFeed(`REQUIRES BLACK MARKET LV.${item.minLevel}`, 'warn');
        return;
      }

      if (currency === 'cash' && s.cash < item.cashCost) {
        runtime.playClick();
        showEventFeed(`NEED $${item.cashCost} FOR ${item.name.toUpperCase()}`, 'warn');
        return;
      }
      if (currency === 'emerald' && s.emeralds < item.emeraldCost) {
        runtime.playClick();
        showEventFeed(`NEED ${item.emeraldCost} EMERALDS FOR ${item.name.toUpperCase()}`, 'warn');
        return;
      }

      // Apply gameplay effect first so we never deduct currency if a room cap blocks placement
      let applied = false;
      let blockReason = 'Cannot apply right now';

      const activeContract = engine.contractOffer.activeId
        ? getContractById(engine.contractOffer.activeId)
        : null;
      const doorHpMult = activeContract?.modifiers.doorHpMult ?? 1;

      switch (itemId) {
        case 'bm_door_boost': {
          const maxDoorIdx = Config.DOORS.length - 1;
          if (rm.doorLv < maxDoorIdx) {
            const prevBaseMax = Math.max(60, Math.round(Config.DOORS[rm.doorLv].hp * doorHpMult));
            const bonusShieldHp = Math.max(0, rm.doorMaxHp - prevBaseMax);
            rm.doorLv += 1;
            const nextBaseMax = Math.max(60, Math.round(Config.DOORS[rm.doorLv].hp * doorHpMult));
            rm.doorMaxHp = nextBaseMax + bonusShieldHp;
            rm.doorHp = rm.doorMaxHp;
            rm.doorBroken = false;
            applied = true;
          } else if (rm.doorHp < rm.doorMaxHp || rm.doorBroken) {
            rm.doorHp = rm.doorMaxHp;
            rm.doorBroken = false;
            applied = true;
          } else {
            blockReason = 'Door is already maxed & full HP';
          }
          break;
        }
        case 'bm_bed_boost': {
          const maxBedIdx = Config.BEDS.length - 1;
          if (rm.bedLv < maxBedIdx) {
            rm.bedLv += 1;
            applied = true;
          } else {
            blockReason = 'Bed is already at max level';
          }
          break;
        }
        case 'bm_turret_kit': {
          applied = placeOrUpgradeRoomBuilding(rm, 'turret', 0, Config.TURRETS.length - 1);
          if (!applied) blockReason = 'All slots full & turrets maxed';
          break;
        }
        case 'bm_blood_cannon': {
          applied = placeOrUpgradeRoomBuilding(
            rm,
            'turret',
            Config.TURRETS.length - 1,
            Config.TURRETS.length - 1,
            'exec',
          );
          if (!applied) blockReason = 'Need an open slot or non-Blood Cannon turret';
          break;
        }
        case 'bm_door_shield': {
          rm.doorMaxHp += 600;
          rm.doorHp = rm.doorMaxHp;
          rm.doorBroken = false;
          rm.repairCd = 0;
          rm.repairSparkT = 1.2;
          applied = true;
          break;
        }
        case 'bm_power_boost': {
          rm.powerCutT = 0;
          for (const slot of rm.slots) {
            if (slot.building) slot.building.stun = 0;
          }
          const placedOrUpgraded = placeOrUpgradeRoomBuilding(
            rm,
            'overclock',
            1,
            Config.OVERCLOCK_NODES.length - 1,
          );
          // Even if overclock nodes are maxed, clearing powerCutT/stun or boosting door repair still succeeds
          if (!placedOrUpgraded) {
            rm.repairCd = 0;
          }
          applied = true;
          break;
        }
        case 'bm_omega_frost': {
          applied = placeOrUpgradeRoomBuilding(
            rm,
            'frost',
            Config.FROST_COILS.length - 1,
            Config.FROST_COILS.length - 1,
            'cryo',
          );
          if (!applied) blockReason = 'Need an open slot or upgradeable Frost Coil';
          break;
        }
        case 'bm_aegis_defense': {
          const droneApplied = placeOrUpgradeRoomBuilding(
            rm,
            'drone',
            Config.REPAIR_DRONES.length - 1,
            Config.REPAIR_DRONES.length - 1,
            'siphon',
          );
          if (!droneApplied && rm.doorHp >= rm.doorMaxHp && !rm.doorBroken) {
            blockReason = 'Need an open slot or upgradeable Repair Drone';
          } else {
            rm.doorBroken = false;
            rm.doorHp = Math.min(rm.doorMaxHp, rm.doorHp + 400);
            applied = true;
          }
          break;
        }
      }

      if (!applied) {
        runtime.playClick();
        showEventFeed(blockReason.toUpperCase(), 'warn');
        return;
      }

      if (currency === 'cash') {
        s.cash -= item.cashCost;
      } else {
        s.emeralds -= item.emeraldCost;
      }

      engine.audio.play('build');
      engine.shockwaves.push({
        x: rm.blackMarketPos.x,
        y: rm.blackMarketPos.y,
        r: 12,
        maxR: 68,
        col: item.accent,
        a: 0.95,
      });
      runtime.emitHudNow();
      const paidLabel = currency === 'cash' ? `$${item.cashCost}` : `${item.emeraldCost}E`;
      showEventFeed(`${item.name.toUpperCase()} ACQUIRED (${paidLabel})`, 'info');
    },
    [showEventFeed],
  );

  const maxStakeable = Math.min(MAX_EMERALD_STAKE, menuEmeraldBalance);
  const clampedStake = Math.max(0, Math.min(maxStakeable, stakeAmount));

  return (
    <main className="game-shell" data-testid="game-shell">
      {/* Isolated 60fps pure Canvas stage */}
      <canvas
        ref={canvasRef}
        id="gameCanvas"
        data-testid="game-canvas"
        className="block w-full h-full touch-none"
      />

      {screen === 'TITLE' && (
        <TitleScreen
          selectedRole={selectedRole}
          onSelectRole={handleSelectRole}
          onPlay={() => requestStartMatch(selectedRole)}
        />
      )}

      {screen === 'MATCHMAKING' && (
        <MatchmakingScreen
          roster={mmRoster}
          filledIds={mmFilledIds}
          progressPct={mmProgress}
        />
      )}

      <MatchErrorBoundary onReturnToTitle={handleReturnToTitle}>
        {screen === 'PLAYING' && hud && hud.playerRole === 'survivor' && runtimeRef.current && (
          <KingOfNightBlackoutOverlay
          engine={runtimeRef.current.engine}
          renderer={runtimeRef.current.renderer}
          playerRole={hud.playerRole}
          mode={hud.mode}
          hudPulse={hud.matchTimer}
        />
      )}

      {(screen === 'PLAYING' || screen === 'PAUSED') && hud && (
        <GameHud
          hud={
            hud.playerRole === 'monster'
              ? {
                  ...hud,
                  monster: null,
                  monsterEvoOffer: runtimeRef.current?.engine.monsterSkillEngine.activeDraft
                    ? { ...hud.monsterEvoOffer, resolved: true }
                    : hud.monsterEvoOffer,
                }
              : hud
          }
          muted={muted}
          scoutActive={scoutActive}
          banner={banner}
          eventFeed={eventFeed}
          blackMarketState={bmState}
          onBlackMarketUpgrade={handleBlackMarketUpgrade}
          onBlackMarketExchangeEmerald={handleBlackMarketExchangeEmerald}
          onBlackMarketBuyItem={handleBlackMarketBuyItem}
          onToggleMute={handleToggleMute}
          onTogglePause={handleTogglePause}
          onDispatch={handleDispatch}
          onCloseDrawer={handleCloseDrawer}
          onPreviewBuildKind={handlePreviewBuildKind}
          onToggleScout={handleToggleScout}
          onScoutZoomIn={handleScoutZoomIn}
          onScoutZoomOut={handleScoutZoomOut}
          onScoutFit={handleScoutFit}
          onEyeDrag={handleEyeDrag}
          onAttachMinimap={handleAttachMinimap}
          onJumpMinimap={handleJumpMinimap}
        />
      )}

      {(screen === 'PLAYING' || screen === 'PAUSED') &&
        hud &&
        hud.playerRole === 'monster' &&
        runtimeRef.current && (
          <MonsterMatchHUD
            engine={runtimeRef.current.engine}
            hud={hud}
            onAttack={() => handleDispatch({ type: 'attack' })}
            onDodge={() => handleDispatch({ type: 'dodge' })}
            onSyncHud={() => runtimeRef.current?.emitHudNow()}
          />
        )}

      {screen === 'PLAYING' && hud && (
        <ContractModal
          mode={hud.mode}
          contractOffer={hud.contractOffer}
          onSelect={handleSelectContract}
        />
      )}

      {(screen === 'PLAYING' || screen === 'PAUSED') &&
        hud?.contractOffer?.activeId &&
        !hud.drawer &&
        (() => {
          const active = getContractById(hud.contractOffer.activeId);
          if (!active) return null;
          const rarity = CONTRACT_RARITIES[active.rarity];
          return (
            <div
              data-testid="active-contract-tag"
              style={{ borderColor: `${rarity.accentColor}88` }}
              className="pointer-events-none absolute bottom-[76px] left-2.5 z-10 flex items-center gap-1.5 rounded-lg border bg-[#090d16]/90 px-2 py-1 text-[10px] font-extrabold tracking-wide text-slate-100 shadow-md"
            >
              <span
                style={{ backgroundColor: rarity.accentColor }}
                className="w-1.5 h-1.5 rounded-full shrink-0"
              />
              <span style={{ color: rarity.accentColor }} className="uppercase">
                {active.name}
              </span>
            </div>
          );
        })()}

      {screen === 'PAUSED' && (
        <PauseModal
          onResume={handleResume}
          onRestart={() => {
            stakedEmeraldsRef.current = 0;
            startInstantMatch(selectedRole);
          }}
          onTitle={handleReturnToTitle}
        />
      )}
      </MatchErrorBoundary>

      {screen === 'ENDED' && endResult && (
        <EndScreen
          result={endResult}
          selectedRole={selectedRole}
          onSelectRole={handleSelectRole}
          onReplay={() => requestStartMatch(selectedRole)}
          onTitle={handleReturnToTitle}
        />
      )}

      {/* Pre-Match Emerald Stake Modal (Survivor Matches) */}
      {stakeModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pre-Match Emerald Stake"
          data-testid="emerald-stake-modal"
          className="absolute inset-0 z-40 flex items-center justify-center px-5 bg-[#04070e]/88 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-[320px] rounded-2xl border border-emerald-400/35 bg-[#0b1220] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)] flex flex-col gap-3">
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-emerald-400">
                  Pre-Match Extraction Loadout
                </div>
                <h2 className="font-display text-2xl font-bold tracking-[0.08em] text-white leading-tight mt-0.5">
                  STAKE EMERALDS
                </h2>
              </div>
              <div className="rounded-lg border border-emerald-400/30 bg-emerald-950/50 px-2.5 py-1 text-right shrink-0">
                <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-300/80">
                  Banked
                </div>
                <div className="text-sm font-black font-mono-num text-emerald-300 flex items-center justify-end gap-1">
                  <svg className="w-3 h-3 shrink-0" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <polygon points="8,1 14,5 12,15 4,15 2,5" />
                  </svg>
                  {menuEmeraldBalance}
                </div>
              </div>
            </div>

            {/* Stake Amount Display + Stepper */}
            <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-300">
                  Bring Into Match
                </span>
                <span
                  data-testid="stake-amount-value"
                  className="text-xl font-black font-mono-num text-emerald-300"
                >
                  {clampedStake}
                  <span className="text-xs font-bold text-slate-400"> / {MAX_EMERALD_STAKE}</span>
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(1, maxStakeable)}
                step={1}
                value={clampedStake}
                disabled={maxStakeable === 0}
                aria-label="Select Emeralds to stake"
                onChange={(e) => setStakeAmount(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              />

              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setStakeAmount(0)}
                  disabled={clampedStake === 0}
                  className="min-h-[36px] rounded-lg border border-white/10 bg-slate-900 hover:bg-slate-800 text-[11px] font-extrabold text-slate-300 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setStakeAmount((v) => Math.max(0, v - 1))}
                  disabled={clampedStake <= 0}
                  className="min-h-[36px] rounded-lg border border-white/10 bg-slate-900 hover:bg-slate-800 text-xs font-extrabold text-slate-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  -1
                </button>
                <button
                  type="button"
                  onClick={() => setStakeAmount((v) => Math.min(maxStakeable, v + 1))}
                  disabled={clampedStake >= maxStakeable}
                  className="min-h-[36px] rounded-lg border border-emerald-400/30 bg-emerald-950/60 hover:bg-emerald-900/60 text-xs font-extrabold text-emerald-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  +1
                </button>
                <button
                  type="button"
                  onClick={() => setStakeAmount(maxStakeable)}
                  disabled={maxStakeable === 0 || clampedStake === maxStakeable}
                  className="min-h-[36px] rounded-lg border border-emerald-400/35 bg-emerald-900/45 hover:bg-emerald-800/60 text-[11px] font-extrabold text-emerald-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  MAX
                </button>
              </div>
            </div>

            {/* Risk / Extraction Notice */}
            <div className="rounded-lg border border-amber-400/25 bg-amber-950/25 px-3 py-2 text-[10.5px] leading-snug text-amber-200/90">
              {menuEmeraldBalance === 0 ? (
                <span>
                  You have <strong className="text-white">0 Emeralds</strong> banked. Extract from Cursed Woods on Victory to build your stash.
                </span>
              ) : (
                <span>
                  Staked Emeralds are <strong className="text-white">deducted on match start</strong> for Black Market exchanges &amp; purchases. Unspent Emeralds are <strong className="text-emerald-300">returned ONLY on Victory</strong> and lost on Defeat.
                </span>
              )}
            </div>

            {/* Actions */}
            <div className="grid grid-cols-5 gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleCancelStakeModal}
                className="col-span-2 min-h-[44px] rounded-xl border border-white/12 bg-slate-900 hover:bg-slate-800 text-xs font-extrabold uppercase tracking-wider text-slate-300 cursor-pointer active:scale-95 transition-transform"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-emerald-stake-btn"
                onClick={handleConfirmStakeAndStart}
                className="col-span-3 min-h-[44px] rounded-xl bg-[#d91e3b] hover:bg-[#eb2646] text-xs font-extrabold uppercase tracking-wider text-white cursor-pointer active:scale-95 transition-transform shadow-[0_6px_20px_rgba(217,30,59,0.4)]"
              >
                {clampedStake > 0 ? `Stake ${clampedStake}E & Play` : 'Play (0E Stake)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
