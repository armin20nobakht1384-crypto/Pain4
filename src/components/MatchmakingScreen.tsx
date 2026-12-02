import React from 'react';
import type { RosterEntry } from '../game/types';

interface MatchmakingScreenProps {
  roster: RosterEntry[];
  filledIds: ReadonlySet<string>;
  progressPct: number;
}

export function MatchmakingScreen({
  roster,
  filledIds,
  progressPct,
}: MatchmakingScreenProps) {
  const filledCount = filledIds.size;

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 px-5 bg-[#060910]/95">
      <div className="text-center">
        <h2 className="font-display text-2xl font-bold tracking-[0.12em] text-white">
          FINDING MATCH...
        </h2>
        <p className="mt-1 text-xs font-bold text-[#f5b942] font-mono-num">
          Filling lobby slots ({filledCount}/{roster.length})
        </p>
      </div>

      <div className="w-full max-w-[300px] flex flex-col gap-2">
        {roster.map((entry) => {
          const isFilled = filledIds.has(entry.id);
          const isMonster = entry.role === 'monster';
          return (
            <div
              key={entry.id}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                entry.isPlayer
                  ? 'bg-slate-800/90 border-[#f5b942]'
                  : isFilled && isMonster
                    ? 'bg-rose-950/85 border-rose-500/60'
                    : isFilled
                      ? 'bg-slate-800/85 border-sky-400/45'
                      : 'bg-white/[0.04] border-white/10 text-slate-400'
              }`}
            >
              <span className={isFilled ? 'text-slate-100' : 'text-slate-400'}>
                {entry.isPlayer ? 'YOU' : isFilled ? entry.name : 'Searching...'}
              </span>
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider ${
                  isMonster ? 'text-rose-400' : 'text-sky-400'
                }`}
              >
                {entry.role}
              </span>
            </div>
          );
        })}
      </div>

      <div className="w-full max-w-[300px] h-1.5 bg-white/10 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#f5b942] transition-[width] duration-75"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>
    </div>
  );
}
