import React from 'react';
import type { MatchEndResult, Role } from '../game/types';
import { RoleToggle } from './TitleScreen';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export function PauseModal({ onResume, onRestart, onTitle }: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
      className="absolute inset-0 z-30 flex items-center justify-center px-6 bg-[#050810]/88"
    >
      <div className="w-full max-w-[280px] bg-[#0e1524] border border-white/15 rounded-2xl p-5 flex flex-col items-center gap-3 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
        <h2 className="font-display text-3xl font-bold tracking-[0.14em] text-white">
          PAUSED
        </h2>
        <p className="text-xs text-slate-400 text-center">
          Press Escape or P at any time to resume.
        </p>

        <div className="w-full flex flex-col gap-2 mt-1">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-xl bg-[#d91e3b] hover:bg-[#eb2646] text-white text-sm font-extrabold tracking-wider cursor-pointer active:scale-95 transition-transform"
          >
            RESUME
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/12 text-slate-100 text-xs font-extrabold tracking-wider cursor-pointer active:scale-95 transition-transform"
          >
            RESTART MATCH
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="w-full py-2.5 rounded-xl bg-transparent hover:bg-white/5 border border-white/10 text-slate-300 text-xs font-bold tracking-wider cursor-pointer active:scale-95 transition-transform"
          >
            MAIN MENU
          </button>
        </div>
      </div>
    </div>
  );
}

interface EndScreenProps {
  result: MatchEndResult;
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
  onReplay: () => void;
  onTitle: () => void;
}

export function EndScreen({
  result,
  selectedRole,
  onSelectRole,
  onReplay,
  onTitle,
}: EndScreenProps) {
  const mins = Math.floor(result.stats.time / 60);
  const secs = Math.floor(result.stats.time % 60)
    .toString()
    .padStart(2, '0');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={result.won ? 'Victory' : 'Defeat'}
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 px-5 bg-[#060910]/94"
    >
      <div className="text-center">
        <h2
          className={`font-display text-4xl font-bold tracking-[0.14em] ${
            result.won
              ? 'text-emerald-400 drop-shadow-[0_0_22px_rgba(74,222,128,0.45)]'
              : 'text-rose-400 drop-shadow-[0_0_22px_rgba(244,63,94,0.5)]'
          }`}
        >
          {result.won ? 'VICTORY' : 'DEFEAT'}
        </h2>
        <p className="mt-1.5 text-xs text-slate-300 max-w-[280px] leading-relaxed">
          {result.sub}
        </p>
      </div>

      <div className="w-full max-w-[296px] bg-[#0f172a]/92 border border-white/14 rounded-2xl p-3.5 grid grid-cols-2 gap-3">
        <div>
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            Time
          </div>
          <div className="text-lg font-extrabold font-mono-num text-white">
            {mins}:{secs}
          </div>
        </div>
        <div>
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            {result.role === 'survivor' ? 'Cash Printed' : 'Eliminations'}
          </div>
          <div className="text-lg font-extrabold font-mono-num text-white">
            {result.role === 'survivor' ? `$${result.stats.cash}` : `${result.stats.kills}/4`}
          </div>
        </div>
        <div>
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            Damage Dealt
          </div>
          <div className="text-lg font-extrabold font-mono-num text-white">
            {result.stats.dmg}
          </div>
        </div>
        <div>
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            Role
          </div>
          <div className="text-lg font-extrabold text-white uppercase">{result.role}</div>
        </div>
      </div>

      <div className="w-full max-w-[296px] flex flex-col items-center gap-3">
        <RoleToggle selectedRole={selectedRole} onSelectRole={onSelectRole} />
        <button
          type="button"
          data-start="true"
          onClick={onReplay}
          className="w-full py-4 px-6 rounded-2xl font-display text-2xl font-bold tracking-[0.14em] text-white bg-[#d91e3b] hover:bg-[#eb2646] active:scale-[0.97] transition-transform cursor-pointer btn-play-pulse"
        >
          PLAY AGAIN
        </button>
        <button
          type="button"
          onClick={onTitle}
          className="text-xs font-bold text-slate-400 hover:text-slate-200 py-1 px-3 cursor-pointer"
        >
          Back to Title
        </button>
      </div>
    </div>
  );
}
