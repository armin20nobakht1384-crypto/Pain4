import React, { useEffect, useState } from 'react';
import type { MatchXpSummary, PlayerProfile } from '../services/accountStorage';
import { HorrorAvatar } from './HorrorAvatars';

interface PostMatchXpPanelProps {
  profile: PlayerProfile;
  summary: MatchXpSummary;
}

export function PostMatchXpPanel({ profile, summary }: PostMatchXpPanelProps) {
  const [revealedCount, setRevealedCount] = useState(0);
  const [displayedTotal, setDisplayedTotal] = useState(0);
  const [barLevel, setBarLevel] = useState(summary.beforeLevel);
  const [barRankTitle, setBarRankTitle] = useState(summary.beforeRankTitle);
  const [barXp, setBarXp] = useState(summary.beforeXp);
  const [barXpMax, setBarXpMax] = useState(summary.beforeXpRequired);
  const [barRatio, setBarRatio] = useState(
    summary.beforeXp / Math.max(1, summary.beforeXpRequired),
  );
  const [showLevelUpFlash, setShowLevelUpFlash] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      setRevealedCount(summary.items.length);
      setDisplayedTotal(summary.totalXp);
      setBarLevel(summary.afterLevel);
      setBarRankTitle(summary.afterRankTitle);
      setBarXp(summary.afterXp);
      setBarXpMax(summary.afterXpRequired);
      setBarRatio(summary.afterXp / Math.max(1, summary.afterXpRequired));
      setShowLevelUpFlash(summary.leveledUp);
      return;
    }

    const timers: number[] = [];
    let rafId = 0;

    // Reset to starting values for fresh match animation
    setRevealedCount(0);
    setDisplayedTotal(0);
    setBarLevel(summary.beforeLevel);
    setBarRankTitle(summary.beforeRankTitle);
    setBarXp(summary.beforeXp);
    setBarXpMax(summary.beforeXpRequired);
    setBarRatio(summary.beforeXp / Math.max(1, summary.beforeXpRequired));
    setShowLevelUpFlash(false);

    // 1. Stagger source rows quickly (90ms apart)
    summary.items.forEach((_, idx) => {
      const tid = window.setTimeout(() => {
        setRevealedCount(idx + 1);
      }, 110 + idx * 105);
      timers.push(tid);
    });

    // 2. Smoothly animate total XP counter & progress bar fill
    const animStart = performance.now() + 140;
    const fillDurationMs = summary.leveledUp ? 1150 : 820;
    const startRatio = summary.beforeXp / Math.max(1, summary.beforeXpRequired);
    const endRatio = summary.afterXp / Math.max(1, summary.afterXpRequired);
    let levelFlashTriggered = false;

    const tick = (now: number) => {
      const elapsed = now - animStart;
      if (elapsed < 0) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const t = Math.min(1, elapsed / fillDurationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayedTotal(Math.round(summary.totalXp * eased));

      if (!summary.leveledUp) {
        const curRatio = startRatio + (endRatio - startRatio) * eased;
        setBarRatio(curRatio);
        setBarXp(Math.round(summary.beforeXp + (summary.afterXp - summary.beforeXp) * eased));
      } else {
        // Phase A (0 -> 0.52): fill old bar to 100%
        // Phase B (0.52 -> 1.0): trigger LEVEL UP flash & fill new level bar from 0 to afterXp
        const split = 0.52;
        if (t < split) {
          const p = 1 - Math.pow(1 - t / split, 2);
          setBarRatio(startRatio + (1 - startRatio) * p);
          setBarXp(
            Math.round(
              summary.beforeXp + (summary.beforeXpRequired - summary.beforeXp) * p,
            ),
          );
        } else {
          if (!levelFlashTriggered) {
            levelFlashTriggered = true;
            setShowLevelUpFlash(true);
            setBarLevel(summary.afterLevel);
            setBarRankTitle(summary.afterRankTitle);
            setBarXpMax(summary.afterXpRequired);
          }
          const p = 1 - Math.pow(1 - (t - split) / (1 - split), 3);
          setBarRatio(endRatio * p);
          setBarXp(Math.round(summary.afterXp * p));
        }
      }

      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayedTotal(summary.totalXp);
        setBarLevel(summary.afterLevel);
        setBarRankTitle(summary.afterRankTitle);
        setBarXp(summary.afterXp);
        setBarXpMax(summary.afterXpRequired);
        setBarRatio(endRatio);
        if (summary.leveledUp) setShowLevelUpFlash(true);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      for (const id of timers) window.clearTimeout(id);
      cancelAnimationFrame(rafId);
    };
  }, [summary]);

  return (
    <section
      aria-label="Match XP Earned"
      data-testid="post-match-xp-panel"
      className={`dossier-panel relative w-full max-w-[304px] rounded-2xl bg-[#0b0c10]/95 border px-3.5 py-3 overflow-hidden transition-colors duration-300 ${
        showLevelUpFlash
          ? 'border-[#ef4444] shadow-[0_0_32px_rgba(220,38,38,0.42)]'
          : 'border-[#991b1b]/70 shadow-[0_12px_32px_rgba(0,0,0,0.75)]'
      }`}
    >
      {/* Dramatic crimson flash overlay on level up */}
      {showLevelUpFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 level-up-flash-overlay"
        />
      )}

      {/* Header row */}
      <div className="relative flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg overflow-hidden border border-[#991b1b]/80 shrink-0 bg-[#07080b]">
            <HorrorAvatar avatarId={profile.avatarId} className="w-full h-full" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#ede6d6] truncate leading-tight">
              {profile.callsign}
            </div>
            <div className="text-[10px] font-semibold tracking-[0.06em] text-[#d6a39a] truncate">
              LV.{barLevel} · {barRankTitle}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[9.5px] font-semibold text-[#8d8478] leading-none">
            XP Earned
          </div>
          <div
            data-testid="xp-earned-total"
            className="text-base font-extrabold font-mono-num text-[#f5efe2] leading-tight"
          >
            +{displayedTotal} XP
          </div>
        </div>
      </div>

      {/* Breakdown rows */}
      <ul className="relative py-2 space-y-1.5">
        {summary.items.map((item, idx) => {
          const visible = idx < revealedCount;
          const isZero = item.xp <= 0;
          return (
            <li
              key={item.id}
              className={`flex items-center justify-between text-[11.5px] transition-all duration-200 ${
                visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
              }`}
            >
              <span className="text-[#c9bfb0] font-medium truncate">
                {item.label}{' '}
                <span className="text-[10px] text-[#7c7369] font-mono-num">
                  ({item.detail})
                </span>
              </span>
              <span
                className={`font-mono-num font-bold shrink-0 ml-2 ${
                  isZero
                    ? 'text-[#5c554e]'
                    : item.accent === 'gold'
                      ? 'text-[#f5b942]'
                      : item.accent === 'crimson'
                        ? 'text-[#f87171]'
                        : 'text-[#ede6d6]'
                }`}
              >
                +{item.xp}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Level Up Banner */}
      {showLevelUpFlash && (
        <div
          data-testid="level-up-banner"
          className="relative mb-2 py-1.5 px-2.5 rounded-lg bg-gradient-to-r from-[#7f1d1d]/90 via-[#b91c1c]/90 to-[#7f1d1d]/90 border border-[#fca5a5]/50 text-center level-up-banner-pop"
        >
          <div className="font-display text-sm font-bold tracking-[0.16em] text-[#fff7ed] leading-none">
            LEVEL UP! · LV.{summary.afterLevel}
          </div>
          {summary.rankUnlocked && (
            <div className="mt-0.5 text-[10px] font-bold tracking-[0.1em] text-[#fde68a]">
              RANK UNLOCKED: {summary.afterRankTitle}
            </div>
          )}
        </div>
      )}

      {/* Animated Crimson XP Progress Bar */}
      <div className="relative pt-1 space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono-num text-[#a89f91]">
          <span>LV.{barLevel}</span>
          <span>
            {barXp} / {barXpMax} XP
          </span>
        </div>
        <div
          className="w-full h-2 rounded-full bg-[#19161b] overflow-hidden border border-white/[0.07]"
          role="progressbar"
          aria-valuenow={barXp}
          aria-valuemin={0}
          aria-valuemax={barXpMax}
          aria-label="Level XP progress"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#7f1d1d] via-[#dc2626] to-[#f87171] shadow-[0_0_12px_rgba(239,68,68,0.65)] origin-left"
            style={{
              transform: `scaleX(${Math.min(1, Math.max(0.015, barRatio))})`,
            }}
          />
        </div>
      </div>
    </section>
  );
}
