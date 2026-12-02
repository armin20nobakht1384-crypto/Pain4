import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ContractModal } from './components/ContractModal';
import { GameHud } from './components/GameHud';
import { MatchmakingScreen } from './components/MatchmakingScreen';
import { EndScreen, PauseModal } from './components/Modals';
import { TitleScreen } from './components/TitleScreen';
import { Config } from './game/config';
import { CONTRACT_RARITIES, getContractById } from './game/cursedContracts';
import { GameEngine } from './game/engine';
import { GameRuntime } from './game/runtime';
import type {
  BannerTone,
  BuildingKind,
  EventFeedTone,
  GameCommand,
  HudSnapshot,
  MatchEndResult,
  Role,
  RosterEntry,
} from './game/types';

type ScreenState = 'TITLE' | 'MATCHMAKING' | 'PLAYING' | 'PAUSED' | 'ENDED';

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

  const [screen, setScreen] = useState<ScreenState>('TITLE');
  const [selectedRole, setSelectedRole] = useState<Role>(initialQuery.current.role);
  const [muted, setMuted] = useState(false);
  const [scoutActive, setScoutActive] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: BannerTone } | null>(null);
  const [eventFeed, setEventFeed] = useState<{ text: string; tone: EventFeedTone } | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [endResult, setEndResult] = useState<MatchEndResult | null>(null);

  // Matchmaking UI state (transient lobby only)
  const [mmRoster, setMmRoster] = useState<RosterEntry[]>([]);
  const [mmFilledIds, setMmFilledIds] = useState<Set<string>>(new Set());
  const [mmProgress, setMmProgress] = useState(0);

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
      onHudUpdate: (snapshot) => setHud(snapshot),
      onBanner: (text, tone) => showBanner(text, tone),
      onEventFeed: (text, tone) => showEventFeed(text, tone),
      onScoutChange: (active) => setScoutActive(active),
      onMatchEnd: (result) => {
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
  }, [clearMatchmakingTimers, showBanner, showEventFeed]);

  const startInstantMatch = useCallback(
    (role: Role, roster?: RosterEntry[]) => {
      clearMatchmakingTimers();
      setEndResult(null);
      setEventFeed(null);
      setScreen('PLAYING');
      runtimeRef.current?.startMatch(role, roster);
    },
    [clearMatchmakingTimers],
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

  // Keyboard shortcuts: Enter/Space on Title starts matchmaking, M toggles mute anywhere
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        const nextMuted = runtimeRef.current?.toggleMute() ?? false;
        setMuted(nextMuted);
        return;
      }
      if (screen === 'TITLE' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startMatchmaking(selectedRole);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, selectedRole, startMatchmaking]);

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
    setBanner(null);
    setEventFeed(null);
    setEndResult(null);
    setHud(null);
    setScreen('TITLE');
    runtimeRef.current?.setModeTitle();
  }, [clearMatchmakingTimers]);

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
          onPlay={() => startMatchmaking(selectedRole)}
        />
      )}

      {screen === 'MATCHMAKING' && (
        <MatchmakingScreen
          roster={mmRoster}
          filledIds={mmFilledIds}
          progressPct={mmProgress}
        />
      )}

      {(screen === 'PLAYING' || screen === 'PAUSED') && hud && (
        <GameHud
          hud={hud}
          muted={muted}
          scoutActive={scoutActive}
          banner={banner}
          eventFeed={eventFeed}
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
          onRestart={() => startInstantMatch(selectedRole)}
          onTitle={handleReturnToTitle}
        />
      )}

      {screen === 'ENDED' && endResult && (
        <EndScreen
          result={endResult}
          selectedRole={selectedRole}
          onSelectRole={handleSelectRole}
          onReplay={() => startMatchmaking(selectedRole)}
          onTitle={handleReturnToTitle}
        />
      )}
    </main>
  );
}
