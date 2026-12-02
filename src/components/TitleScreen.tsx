import React from 'react';
import type { Role } from '../game/types';
import { ShieldIcon, SkullIcon, TitleEmblem } from './Icons';

interface RoleToggleProps {
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
}

export function RoleToggle({ selectedRole, onSelectRole }: RoleToggleProps) {
  return (
    <div
      className="grid grid-cols-2 w-full bg-[#0d1424]/95 border border-white/15 rounded-xl p-1 gap-1"
      role="group"
      aria-label="Select Role"
    >
      <button
        type="button"
        onClick={() => onSelectRole('survivor')}
        aria-pressed={selectedRole === 'survivor'}
        className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap transition-transform active:scale-95 cursor-pointer ${
          selectedRole === 'survivor'
            ? 'bg-sky-600 text-white shadow-[0_4px_14px_rgba(14,165,233,0.45)]'
            : 'bg-transparent text-slate-400 hover:text-slate-200'
        }`}
      >
        <ShieldIcon className="w-4 h-4 shrink-0" />
        <span>SURVIVOR</span>
      </button>
      <button
        type="button"
        onClick={() => onSelectRole('monster')}
        aria-pressed={selectedRole === 'monster'}
        className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap transition-transform active:scale-95 cursor-pointer ${
          selectedRole === 'monster'
            ? 'bg-rose-700 text-white shadow-[0_4px_14px_rgba(225,29,72,0.5)]'
            : 'bg-transparent text-slate-400 hover:text-slate-200'
        }`}
      >
        <SkullIcon className="w-4 h-4 shrink-0" />
        <span>MONSTER</span>
      </button>
    </div>
  );
}

interface TitleScreenProps {
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
  onPlay: () => void;
}

export function TitleScreen({ selectedRole, onSelectRole, onPlay }: TitleScreenProps) {
  return (
    <div
      className="absolute inset-0 z-30 flex flex-col items-center justify-between px-5 pt-[11%] pb-[8%]"
      style={{
        background:
          'linear-gradient(180deg, rgba(6,9,16,0.78) 0%, rgba(6,9,16,0.34) 44%, rgba(6,9,16,0.95) 100%)',
      }}
    >
      <div className="w-full flex flex-col items-center text-center">
        <TitleEmblem />
        <p className="mt-3 text-xs font-medium text-slate-200 max-w-[275px] leading-relaxed drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
          Fortify your room &amp; print cash by night. Team up and hunt the monster at dawn.
        </p>
      </div>

      <div className="w-full max-w-[296px] flex flex-col items-center gap-3.5">
        <RoleToggle selectedRole={selectedRole} onSelectRole={onSelectRole} />

        <button
          type="button"
          data-start="true"
          onClick={onPlay}
          className="w-full py-4 px-6 rounded-2xl font-display text-2xl font-bold tracking-[0.14em] text-white bg-[#d91e3b] hover:bg-[#eb2646] active:scale-[0.97] transition-transform cursor-pointer btn-play-pulse"
        >
          PLAY
        </button>

        <p className="text-[11px] font-medium text-slate-400 text-center tracking-wide whitespace-nowrap">
          4 Survivors vs 1 Monster · Drag / WASD · Tap Room
        </p>
      </div>
    </div>
  );
}
