import React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  getRankTitle,
  getXpForNextLevel,
  type PlayerProfile,
} from '../services/accountStorage';
import { HorrorAvatar } from './HorrorAvatars';

interface ProfileCardProps {
  profile: PlayerProfile;
  onOpen: () => void;
}

export function ProfileCard({ profile, onOpen }: ProfileCardProps) {
  const xpRequired = getXpForNextLevel(profile.level);
  const pct = Math.min(100, Math.max(0, (profile.xp / Math.max(1, xpRequired)) * 100));
  const rankTitle = getRankTitle(profile.level);

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="profile-card"
      aria-label={`Open Survivor Dossier for ${profile.callsign}, Level ${profile.level} ${rankTitle}`}
      className="dossier-panel group relative w-full max-w-[316px] min-h-[68px] flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[#0b0c10]/92 border border-[#991b1b]/65 hover:border-[#dc2626]/85 text-left transition-all duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dc2626] shadow-[0_8px_28px_rgba(0,0,0,0.72),0_0_20px_rgba(153,27,27,0.18)]"
    >
      {/* Portrait frame with Level stamp */}
      <div className="relative shrink-0">
        <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#991b1b]/80 bg-[#07080b] shadow-[inset_0_0_12px_rgba(0,0,0,0.8)]">
          <HorrorAvatar avatarId={profile.avatarId} className="w-full h-full" />
        </div>
        <span
          className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded bg-[#7f1d1d] border border-[#ef4444]/60 text-[9.5px] font-extrabold font-mono-num leading-none text-[#f5efe2] shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
        >
          LV.{profile.level}
        </span>
      </div>

      {/* Callsign, Rank Title & XP bar */}
      <div className="min-w-0 flex-1 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13.5px] font-bold tracking-[0.015em] text-[#ede6d6] truncate">
            {profile.callsign}
          </span>
          <span className="text-[10px] font-mono-num text-[#a89f91] shrink-0">
            {profile.xp}/{xpRequired} XP
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-[#d6a39a] truncate">
          <span className="truncate">{rankTitle}</span>
          <span aria-hidden="true" className="text-[#6e645b]">·</span>
          <span className="text-[#a89f91] font-mono-num shrink-0">
            {profile.stats.wins}W / {profile.stats.matchesPlayed}M
          </span>
        </div>

        {/* Crimson XP bar */}
        <div
          className="w-full h-1.5 rounded-full bg-[#19161b] overflow-hidden border border-white/[0.06]"
          role="progressbar"
          aria-valuenow={profile.xp}
          aria-valuemin={0}
          aria-valuemax={xpRequired}
          aria-label="Account XP progress"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#7f1d1d] via-[#b91c1c] to-[#ef4444] shadow-[0_0_8px_rgba(239,68,68,0.55)] transition-transform duration-300 origin-left"
            style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }}
          />
        </div>
      </div>

      <ChevronRight
        className="w-4 h-4 shrink-0 text-[#9b8d7e] group-hover:text-[#ede6d6] group-hover:translate-x-0.5 transition-all"
        aria-hidden="true"
      />
    </button>
  );
}
