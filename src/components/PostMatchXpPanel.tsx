import React, { useEffect, useState } from 'react';
import {
  getNightmareProgress,
  getWinStreakBounty,
  requestRewardedAd,
} from '../game/metaProgression';
import {
  accountStorageService,
  type MatchXpSummary,
  type PlayerProfile,
  type PostMatchMetaSummary,
} from '../services/accountStorage';
import { HorrorAvatar } from './HorrorAvatars';

interface PostMatchXpPanelProps {
  profile: PlayerProfile;
  summary: MatchXpSummary;
  metaRewards?: PostMatchMetaSummary;
  onProfileChange?: (profile: PlayerProfile) => void;
}

export function PostMatchXpPanel({
  profile,
  summary,
  metaRewards,
  onProfileChange,
}: PostMatchXpPanelProps) {
  const [localProfile, setLocalProfile] = useState<PlayerProfile>(profile);
  const [adBusy, setAdBusy] = useState<'keep_streak' | 'double_rewards' | null>(null);
  const [streakKept, setStreakKept] = useState(false);
  const [localDoubled, setLocalDoubled] = useState(
    Boolean(profile.lastMatchRewards?.doubled),
  );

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
    setLocalProfile(profile);
    setLocalDoubled(Boolean(profile.lastMatchRewards?.doubled));
  }, [profile]);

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

    setRevealedCount(0);
    setDisplayedTotal(0);
    setBarLevel(summary.beforeLevel);
    setBarRankTitle(summary.beforeRankTitle);
    setBarXp(summary.beforeXp);
    setBarXpMax(summary.beforeXpRequired);
    setBarRatio(summary.beforeXp / Math.max(1, summary.beforeXpRequired));
    setShowLevelUpFlash(false);

    summary.items.forEach((_, idx) => {
      const tid = window.setTimeout(() => {
        setRevealedCount(idx + 1);
      }, 90 + idx * 80);
      timers.push(tid);
    });

    const animStart = performance.now() + 100;
    const fillDurationMs = summary.leveledUp ? 950 : 680;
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

  const lastRewards = localProfile.lastMatchRewards;
  const isDoubled = localDoubled || Boolean(lastRewards?.doubled);
  const mult = isDoubled ? 2 : 1;

  const baseShardsEarned = metaRewards?.soulShardsEarned ?? lastRewards?.soulShards ?? 0;
  const displayShardsEarned = baseShardsEarned * mult;

  const wonMatch =
    metaRewards !== undefined
      ? metaRewards.winStreakAfter > 0
      : Boolean(lastRewards?.won);
  const baseKeysEarned = wonMatch
    ? metaRewards?.bloodKeysEarned ?? lastRewards?.bloodKeys ?? 0
    : 0;
  const displayKeysEarned = baseKeysEarned * mult;

  const baseNightmareXpEarned =
    metaRewards?.nightmareXpEarned ?? lastRewards?.nightmareXp ?? 0;
  const displayNightmareXpEarned = baseNightmareXpEarned * mult;

  const nightmareProg = getNightmareProgress(localProfile.nightmareXp);
  const bounty = getWinStreakBounty(localProfile.winStreak);

  const shardChips = (metaRewards?.shardBreakdown ?? [])
    .filter((b) => b.shards > 0)
    .map((b) => `${b.label} +${b.shards * mult}`);

  const priorStreak = metaRewards?.winStreakBefore ?? localProfile.restorableWinStreak;
  const canShowKeepStreak =
    !wonMatch &&
    !streakKept &&
    priorStreak >= 3 &&
    localProfile.winStreak === 0 &&
    localProfile.restorableWinStreak >= 3;

  const isHighActionMatch = baseShardsEarned >= 45 || summary.totalXp >= 150;
  const canShowDoubleRewards =
    !isDoubled &&
    Boolean(lastRewards && !lastRewards.doubled) &&
    (wonMatch || isHighActionMatch);

  const handleKeepStreak = async () => {
    if (adBusy || !canShowKeepStreak) return;
    setAdBusy('keep_streak');
    try {
      const ok = await requestRewardedAd('keep_streak');
      if (ok) {
        const res = accountStorageService.keepStreak();
        if (res.ok) {
          setStreakKept(true);
          setLocalProfile(res.profile);
          onProfileChange?.(res.profile);
        }
      }
    } finally {
      setAdBusy(null);
    }
  };

  const handleDoubleRewards = async () => {
    if (adBusy || !canShowDoubleRewards) return;
    setAdBusy('double_rewards');
    try {
      const ok = await requestRewardedAd('double_rewards');
      if (ok) {
        const res = accountStorageService.doubleLastMatchRewards();
        if (res.ok) {
          setLocalDoubled(true);
          setLocalProfile(res.profile);
          onProfileChange?.(res.profile);
        }
      }
    } finally {
      setAdBusy(null);
    }
  };

  return (
    <section
      aria-label="Match XP Earned"
      data-testid="post-match-xp-panel"
      className={`dossier-panel relative w-full max-w-[316px] rounded-2xl bg-[#0b0c10]/95 border px-3.5 py-2.5 overflow-hidden transition-colors duration-300 ${
        showLevelUpFlash
          ? 'border-[#ef4444] shadow-[0_0_32px_rgba(220,38,38,0.42)]'
          : 'border-[#991b1b]/70 shadow-[0_12px_32px_rgba(0,0,0,0.75)]'
      }`}
    >
      {showLevelUpFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 level-up-flash-overlay"
        />
      )}

      {/* Header row */}
      <div className="relative flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg overflow-hidden border border-[#991b1b]/80 shrink-0 bg-[#07080b]">
            <HorrorAvatar avatarId={localProfile.avatarId} className="w-full h-full" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#ede6d6] truncate leading-tight">
              {localProfile.callsign}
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
            +{displayedTotal * mult} XP
          </div>
        </div>
      </div>

      {/* Meta-Progression Rewards Strip: Soul Shards, Blood Keys, Streak & Bounty */}
      <div className="relative py-2 border-b border-white/[0.08] space-y-1.5">
        <div className="flex items-center justify-between gap-1.5 flex-wrap text-[11px] font-bold">
          <span
            data-testid="post-match-shards"
            className="px-2 py-0.5 rounded-md bg-amber-950/65 border border-amber-500/40 text-amber-200 tabular-nums"
          >
            +{displayShardsEarned} Soul Shards
          </span>

          {wonMatch && displayKeysEarned > 0 && (
            <span
              data-testid="post-match-blood-keys"
              className="px-2 py-0.5 rounded-md bg-rose-950/75 border border-rose-500/50 text-rose-200 tabular-nums"
            >
              +{displayKeysEarned} Blood {displayKeysEarned === 1 ? 'Key' : 'Keys'}
            </span>
          )}

          <span
            data-testid="post-match-streak"
            className="ml-auto flex items-center gap-1 text-orange-300 tabular-nums"
          >
            <span>🔥 {localProfile.winStreak} Streak</span>
            {bounty.isBountyActive && (
              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-black tracking-wider text-white">
                BOUNTY
              </span>
            )}
          </span>
        </div>

        {shardChips.length > 0 && (
          <p className="text-[10px] text-[#a89f91] leading-snug">
            {shardChips.join(' · ')}
          </p>
        )}
      </div>

      {/* Compact Breakdown rows */}
      <ul className="relative py-1.5 space-y-1">
        {summary.items.map((item, idx) => {
          const visible = idx < revealedCount;
          const isZero = item.xp <= 0;
          return (
            <li
              key={item.id}
              className={`flex items-center justify-between text-[11px] transition-all duration-150 ${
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
                +{item.xp * mult}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Level Up Banner */}
      {showLevelUpFlash && (
        <div
          data-testid="level-up-banner"
          className="relative mb-1.5 py-1 px-2.5 rounded-lg bg-gradient-to-r from-[#7f1d1d]/90 via-[#b91c1c]/90 to-[#7f1d1d]/90 border border-[#fca5a5]/50 text-center level-up-banner-pop"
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

      {/* Animated Crimson XP & Nightmare XP Progress Bars */}
      <div className="relative pt-1 space-y-1.5">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px] font-mono-num text-[#a89f91]">
            <span>LV.{barLevel}</span>
            <span>
              {barXp} / {barXpMax} XP
            </span>
          </div>
          <div
            className="w-full h-1.5 rounded-full bg-[#19161b] overflow-hidden border border-white/[0.07]"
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

        <div className="space-y-0.5" data-testid="nightmare-xp-progress">
          <div className="flex items-center justify-between text-[10px] font-mono-num text-purple-300/90">
            <span>
              Nightmare LV.{nightmareProg.level}
              {displayNightmareXpEarned > 0 ? ` (+${displayNightmareXpEarned})` : ''}
            </span>
            <span>
              {nightmareProg.currentLevelXp} / {nightmareProg.xpForNextLevel}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#19161b] overflow-hidden border border-purple-500/20">
            <div
              className="h-full rounded-full bg-gradient-to-r from-purple-800 via-purple-500 to-fuchsia-400 origin-left"
              style={{
                transform: `scaleX(${Math.min(1, Math.max(0.02, nightmareProg.progress01))})`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Strictly Opt-In Rewarded Ad Buttons (one-time per match) */}
      {(canShowKeepStreak || canShowDoubleRewards) && (
        <div className="relative pt-2 mt-1.5 border-t border-white/[0.08] flex flex-col gap-1.5">
          {canShowKeepStreak && (
            <button
              type="button"
              data-testid="keep-streak-ad-btn"
              disabled={adBusy !== null}
              onClick={handleKeepStreak}
              className="w-full py-1.5 px-3 rounded-lg bg-orange-950/85 hover:bg-orange-900/90 border border-orange-400/50 text-orange-100 text-[11px] font-extrabold tracking-wide cursor-pointer disabled:opacity-60 disabled:cursor-wait transition-colors"
            >
              {adBusy === 'keep_streak'
                ? 'Watching Ad...'
                : `Keep My Streak (🔥 ${priorStreak} · Ad)`}
            </button>
          )}

          {canShowDoubleRewards && (
            <button
              type="button"
              data-testid="double-rewards-ad-btn"
              disabled={adBusy !== null}
              onClick={handleDoubleRewards}
              className="w-full py-1.5 px-3 rounded-lg bg-amber-950/85 hover:bg-amber-900/90 border border-amber-400/50 text-amber-100 text-[11px] font-extrabold tracking-wide cursor-pointer disabled:opacity-60 disabled:cursor-wait transition-colors"
            >
              {adBusy === 'double_rewards'
                ? 'Watching Ad...'
                : 'Double Rewards (2x · Ad)'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
