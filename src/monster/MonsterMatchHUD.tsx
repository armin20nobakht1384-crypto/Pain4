import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Config } from '../game/config';
import type { GameEngine } from '../game/engine';
import type { Renderer25D } from '../game/renderer';
import type { HudSnapshot } from '../game/types';
import {
  BLOOD_CRYSTAL_HEAL_COOLDOWN_SEC,
  BLOOD_CRYSTAL_HEAL_COST,
  type MonsterSkillActionResult,
} from './monsterSkillEngine';
import {
  MONSTER_CODEX_TIERS,
  MONSTER_SKILLS,
  getMonsterSkillById,
  getMonsterSkillsByTier,
  type MonsterSkillDefinition,
  type MonsterSkillId,
  type MonsterSkillTier,
} from './monsterSkills';
import type {
  MonsterRaceAbilityDefinition,
  MonsterRaceAbilityId,
} from './monsterRaces';

// ============================================================================
// Tier Visual Tokens (High-Contrast Dark Obsidian & Infernal Crimson Theme)
// ============================================================================

interface TierStyle {
  label: string;
  costLabel: string;
  cardBorder: string;
  cardBg: string;
  buttonBorder: string;
  buttonBg: string;
  accentText: string;
  ringStroke: string;
}

const TIER_STYLES: Record<MonsterSkillTier, TierStyle> = {
  base: {
    label: 'BASE',
    costLabel: 'BASE',
    cardBorder: 'border-rose-400/65',
    cardBg: 'bg-[#170c15]',
    buttonBorder: 'border-rose-400/75',
    buttonBg: 'bg-[#1c1018]',
    accentText: 'text-rose-300',
    ringStroke: '#fb7185',
  },
  common: {
    label: 'COMMON',
    costLabel: '1 CRYSTAL',
    cardBorder: 'border-slate-300/65',
    cardBg: 'bg-[#101726]',
    buttonBorder: 'border-slate-300/70',
    buttonBg: 'bg-[#121a2a]',
    accentText: 'text-slate-200',
    ringStroke: '#cbd5e1',
  },
  rare: {
    label: 'RARE',
    costLabel: '2 CRYSTALS',
    cardBorder: 'border-violet-400/85',
    cardBg: 'bg-[#160d29]',
    buttonBorder: 'border-violet-400/85',
    buttonBg: 'bg-[#1a1030]',
    accentText: 'text-violet-300',
    ringStroke: '#a78bfa',
  },
  legendary: {
    label: 'LEGENDARY',
    costLabel: '4 CRYSTALS',
    cardBorder: 'border-amber-400/95',
    cardBg: 'bg-[#241307]',
    buttonBorder: 'border-amber-400/95',
    buttonBg: 'bg-[#2a1507]',
    accentText: 'text-amber-300',
    ringStroke: '#fbbf24',
  },
};

const SKILL_SHORT_LABELS: Partial<Record<MonsterSkillId, string>> = {
  shadow_dash: 'DASH',
  blood_frenzy: 'FRENZY',
  king_of_night: 'NIGHT',
  hellfire_emp: 'EMP',
  summon_demons: 'DEMONS',
};

function getShortSkillLabel(skill: MonsterSkillDefinition): string {
  const mapped = SKILL_SHORT_LABELS[skill.id as MonsterSkillId];
  if (mapped) return mapped;
  const words = skill.name.trim().split(/\s+/);
  return (words[words.length - 1] ?? skill.name).slice(0, 6).toUpperCase();
}

function formatCooldownSeconds(sec: number): string {
  if (sec <= 0) return '';
  if (sec < 1) return sec.toFixed(1);
  return `${Math.ceil(sec)}`;
}

// ============================================================================
// Geometric / CSS Vector Icons (Dynamically mapped from MONSTER_SKILLS)
// ============================================================================

function BloodCrystalGlyph({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <polygon
        points="12,2 20,9.5 16.2,22 7.8,22 4,9.5"
        fill="#e11d48"
        stroke="#fda4af"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <polygon points="12,2 16.5,9.5 12,22 7.5,9.5" fill="#fb7185" fillOpacity="0.48" />
      <line x1="4" y1="9.5" x2="20" y2="9.5" stroke="#ffe4e6" strokeOpacity="0.65" strokeWidth="1.2" />
    </svg>
  );
}

function ClawGlyph({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
      <path d="M5 19c2-6 5-10 9-14" />
      <path d="M10 20c2-5.5 5-9.5 9-13.5" />
      <path d="M15.5 20c1.4-3.8 3.2-6.8 5.5-9.5" />
    </svg>
  );
}

function HealCrossGlyph({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <polygon
        points="12,2 19,6 19,18 12,22 5,18 5,6"
        stroke="currentColor"
        strokeWidth="1.7"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path d="M12 7.5v9M7.5 12h9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function PadlockGlyph({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" aria-hidden="true">
      <rect
        x="4"
        y="9"
        width="12"
        height="8.5"
        rx="2"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path d="M6.8 9V6.5a3.2 3.2 0 0 1 6.4 0V9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function TeleportBlinkGlyph({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="12,2.5 20.5,12 12,21.5 3.5,12" fill="currentColor" fillOpacity="0.18" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      <path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2" />
    </svg>
  );
}

function MonsterRaceAbilityIcon({
  ability,
  className = 'w-4 h-4',
}: {
  ability: MonsterRaceAbilityDefinition;
  className?: string;
}) {
  if (ability.iconPath) {
    return (
      <img
        src={ability.iconPath}
        alt=""
        aria-hidden="true"
        className={`${className} object-contain pointer-events-none`}
      />
    );
  }

  switch (ability.id as MonsterRaceAbilityId) {
    case 'invisible_web':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" strokeDasharray="3 2" />
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6L6 18" strokeOpacity="0.7" />
        </svg>
      );
    case 'parasite_cocoon':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="6" ry="8.5" fill="currentColor" fillOpacity="0.2" />
          <path d="M7.5 9.5l9 2M7 13.5l10 1.5M8.5 17l7-1" strokeLinecap="round" />
        </svg>
      );
    case 'mimic_crate':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
          <rect x="4.5" y="4.5" width="15" height="15" rx="1.5" fill="currentColor" fillOpacity="0.16" />
          <path d="M4.5 12h15M12 4.5v15" strokeOpacity="0.75" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'hunter_leap':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 17l5-5-5-5" />
          <path d="M11.5 18l7.5-6-7.5-6" />
        </svg>
      );
    case 'eclipse_howl':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity="0.22" />
          <path d="M15.5 6.5a6 6 0 1 0 0 11 5 5 0 1 1 0-11z" fill="currentColor" />
        </svg>
      );
    case 'feral_fury':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M5 19L12.5 4.5" />
          <path d="M10 20L17.5 6" />
          <path d="M15.5 19.5L20 11" />
        </svg>
      );
    case 'false_skin':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,3 20,12 12,21 4,12" fill="currentColor" fillOpacity="0.18" />
          <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2 2" />
          <circle cx="8.8" cy="11.5" r="1.2" fill="currentColor" />
          <circle cx="15.2" cy="11.5" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'emerald_bait':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,3 18.5,12 12,21 5.5,12" fill="currentColor" fillOpacity="0.24" />
          <path d="M5.5 12h13" strokeOpacity="0.7" />
        </svg>
      );
    case 'decoy_shadow':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
          <circle cx="9.5" cy="12" r="5.5" strokeDasharray="2.5 2" />
          <circle cx="15" cy="12" r="5.5" fill="currentColor" fillOpacity="0.22" />
        </svg>
      );
  }
}

export function MonsterSkillIcon({
  skill,
  className = 'w-5 h-5',
}: {
  skill: MonsterSkillDefinition;
  className?: string;
}) {
  if (skill.iconPath) {
    return (
      <img
        src={skill.iconPath}
        alt=""
        aria-hidden="true"
        className={`${className} object-contain pointer-events-none`}
      />
    );
  }

  switch (skill.id as MonsterSkillId) {
    case 'shadow_dash':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 17l5-5-5-5" />
          <path d="M11 18l7-6-7-6" />
          <path d="M2 12h6" strokeOpacity="0.6" />
        </svg>
      );
    case 'blood_frenzy':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
          <path d="M4 19L12 4l2.5 5.5" />
          <path d="M9.5 20L17 6l3 5" />
          <path d="M5 12h14" strokeOpacity="0.45" strokeDasharray="2 3" />
        </svg>
      );
    case 'thick_hide':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,2.5 20,6.5 18.5,16 12,21.5 5.5,16 4,6.5" fill="currentColor" fillOpacity="0.16" />
          <polygon points="12,6.5 16,9 15,14.8 12,17.5 9,14.8 8,9" />
        </svg>
      );
    case 'razor_claws':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
          <path d="M4 18L13 4" />
          <path d="M9 20L18 6" />
          <path d="M15 20L20.5 11.5" />
        </svg>
      );
    case 'forest_stalker':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <polygon points="12,3 18.5,13 5.5,13" fill="currentColor" fillOpacity="0.18" />
          <polygon points="12,8.5 19.5,18.5 4.5,18.5" />
          <path d="M12 18.5V22" />
        </svg>
      );
    case 'infernal_feast':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,3 19,10 12,21 5,10" fill="currentColor" fillOpacity="0.18" />
          <path d="M8.5 10.5L12 14l3.5-3.5" />
          <path d="M6 5l2.5 2.5M18 5l-2.5 2.5" strokeLinecap="round" />
        </svg>
      );
    case 'stone_skin':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="currentColor" fillOpacity="0.15" />
          <path d="M12 2v20M3 7l9 5 9-5" strokeOpacity="0.7" />
        </svg>
      );
    case 'vampiric_claws':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3.2C12 3.2 6.5 10.2 6.5 14.5a5.5 5.5 0 0 0 11 0C17.5 10.2 12 3.2 12 3.2z" fill="currentColor" fillOpacity="0.22" />
          <path d="M10 14.5l2 2.2 2-2.2" strokeLinecap="round" />
        </svg>
      );
    case 'crushing_blow':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <polygon points="12,2.5 14.8,8.5 21.5,9.2 16.5,13.6 18,20.5 12,17 6,20.5 7.5,13.6 2.5,9.2 9.2,8.5" fill="currentColor" fillOpacity="0.16" />
        </svg>
      );
    case 'cursed_aura':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" strokeDasharray="3.5 2.5" />
          <circle cx="12" cy="12" r="4.5" fill="currentColor" fillOpacity="0.22" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'king_of_night':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 9l3.5 2.5L12 5.5l4.5 6L20 9l-2 9.5H6L4 9z" fill="currentColor" fillOpacity="0.22" />
          <circle cx="12" cy="13.5" r="2" fill="currentColor" />
        </svg>
      );
    case 'hellfire_emp':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="13.5,2.5 5.5,13 11.5,13 10.5,21.5 18.5,11 12.5,11" fill="currentColor" fillOpacity="0.22" />
        </svg>
      );
    case 'summon_demons':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12,3 21,19.5 3,19.5" fill="currentColor" fillOpacity="0.14" />
          <path d="M8.5 11.5l1.5 2 1.5-2M12.5 11.5l1.5 2 1.5-2" />
          <path d="M9 16.5h6" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <polygon points="12,3 20,12 12,21 4,12" fill="currentColor" fillOpacity="0.18" />
        </svg>
      );
  }
}

// ============================================================================
// Radial Cooldown Touch Skill Button
// ============================================================================

interface ActiveSkillTouchButtonProps {
  skill: MonsterSkillDefinition;
  cooldownSec: number;
  activeRemainingSec: number;
  locked: boolean;
  compact: boolean;
  onActivate: (skillId: MonsterSkillId) => void;
}

function ActiveSkillTouchButton({
  skill,
  cooldownSec,
  activeRemainingSec,
  locked,
  compact,
  onActivate,
}: ActiveSkillTouchButtonProps) {
  const tierStyle = TIER_STYLES[skill.tier];
  const isActive = activeRemainingSec > 0;
  const onCooldown = cooldownSec > 0;
  const disabled = locked || onCooldown;

  const sizeClass = compact ? 'w-[48px] h-[48px]' : 'w-[54px] h-[54px]';
  const radius = 21;
  const circumference = 2 * Math.PI * radius;

  const maxCd = Math.max(0.01, skill.cooldownSec);
  const cdProgress = onCooldown ? Math.max(0, Math.min(1, cooldownSec / maxCd)) : 0;
  const durationParam = Number(skill.params.durationSec) || 0;
  const activeProgress =
    isActive && durationParam > 0 ? Math.max(0, Math.min(1, activeRemainingSec / durationParam)) : 0;

  const ringFraction = isActive ? activeProgress : cdProgress;
  const dashOffset = circumference * (1 - ringFraction);

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={`monster-skill-btn-${skill.id}`}
      aria-label={`${skill.name}${onCooldown ? ` (${Math.ceil(cooldownSec)}s cooldown)` : ''}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onActivate(skill.id as MonsterSkillId);
        e.currentTarget.blur();
      }}
      className={`relative ${sizeClass} rounded-full border-2 flex flex-col items-center justify-center gap-0.5 select-none overflow-hidden transition-transform duration-100 shadow-[0_6px_18px_rgba(0,0,0,0.72)] ${
        isActive
          ? `${tierStyle.buttonBg} border-white text-white shadow-[0_0_20px_rgba(244,63,94,0.55)] cursor-pointer active:scale-95`
          : disabled
            ? `${tierStyle.buttonBg} border-white/20 text-slate-300 cursor-not-allowed`
            : `${tierStyle.buttonBg} ${tierStyle.buttonBorder} text-white cursor-pointer active:scale-92`
      }`}
    >
      {/* Radial SVG Cooldown / Active Duration Ring */}
      {(onCooldown || isActive) && (
        <svg
          viewBox="0 0 48 48"
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="3"
          />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={isActive ? '#ffffff' : tierStyle.ringStroke}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
      )}

      {(locked || onCooldown) && !isActive ? (
        <span className="text-[11px] font-black font-mono-num tabular-nums text-white pointer-events-none">
          {locked ? 'LOCK' : `${formatCooldownSeconds(cooldownSec)}s`}
        </span>
      ) : (
        <>
          <MonsterSkillIcon
            skill={skill}
            className={`${compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} ${tierStyle.accentText} shrink-0`}
          />
          <span className="text-[7px] font-black tracking-[0.06em] leading-none text-slate-100">
            {isActive ? `${formatCooldownSeconds(activeRemainingSec)}s` : getShortSkillLabel(skill)}
          </span>
        </>
      )}
    </button>
  );
}

// ============================================================================
// Race Ability Touch Button (Mana Cost, Radial/Numeric CD, Low-Mana & Lock)
// ============================================================================

interface RaceAbilityTouchButtonProps {
  ability: MonsterRaceAbilityDefinition;
  currentMana: number;
  cooldownSec: number;
  activeRemainingSec: number;
  levelUnlocked: boolean;
  isPrep: boolean;
  onActivate: (slotIndex: 0 | 1 | 2) => void;
}

function RaceAbilityTouchButton({
  ability,
  currentMana,
  cooldownSec,
  activeRemainingSec,
  levelUnlocked,
  isPrep,
  onActivate,
}: RaceAbilityTouchButtonProps) {
  const isActive = activeRemainingSec > 0;
  const onCooldown = cooldownSec > 0;
  const lowMana = levelUnlocked && !onCooldown && !isActive && currentMana + 1e-6 < ability.manaCost;
  const disabled = !levelUnlocked || isPrep || onCooldown || lowMana;

  const radius = 17.5;
  const circumference = 2 * Math.PI * radius;
  const maxCd = Math.max(0.01, ability.cooldownSec);
  const cdProgress = onCooldown ? Math.max(0, Math.min(1, cooldownSec / maxCd)) : 0;
  const durParam = Number(ability.params.durationSec) || Number(ability.params.burstDurationSec) || 0;
  const activeProgress =
    isActive && durParam > 0 ? Math.max(0, Math.min(1, activeRemainingSec / durParam)) : 0;
  const ringFraction = isActive ? activeProgress : cdProgress;
  const dashOffset = circumference * (1 - ringFraction);

  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid={`monster-race-btn-${ability.id}`}
      aria-label={`${ability.name} (${ability.manaCost} Mana${!levelUnlocked ? `, unlocks Lv ${ability.unlockLevel}` : onCooldown ? `, ${Math.ceil(cooldownSec)}s cooldown` : ''})`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) {
          onActivate(ability.slotIndex);
        }
        e.currentTarget.blur();
      }}
      style={{
        borderColor: isActive
          ? '#ffffff'
          : !levelUnlocked || isPrep
            ? 'rgba(255,255,255,0.16)'
            : lowMana
              ? 'rgba(148,163,184,0.35)'
              : onCooldown
                ? 'rgba(255,255,255,0.22)'
                : ability.accentColor,
      }}
      className={`relative w-[42px] h-[42px] rounded-full border-2 flex flex-col items-center justify-center select-none overflow-hidden transition-all duration-100 shadow-[0_6px_16px_rgba(0,0,0,0.75)] ${
        isActive
          ? 'bg-[#2a0c21] text-white shadow-[0_0_16px_rgba(217,70,239,0.55)] cursor-pointer active:scale-95'
          : !levelUnlocked
            ? 'bg-[#09070f] text-amber-300/90 cursor-not-allowed'
            : lowMana
              ? 'bg-[#120b16] text-slate-400 cursor-not-allowed opacity-55'
              : disabled
                ? 'bg-[#120b16] text-slate-300 cursor-not-allowed'
                : 'bg-[#1b0b18] text-white cursor-pointer active:scale-92'
      }`}
    >
      {/* Radial Cooldown / Active Duration Ring */}
      {(onCooldown || isActive) && levelUnlocked && (
        <svg
          viewBox="0 0 42 42"
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx="21"
            cy="21"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="2.5"
          />
          <circle
            cx="21"
            cy="21"
            r={radius}
            fill="none"
            stroke={isActive ? '#ffffff' : ability.accentColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
      )}

      {/* Mutually Exclusive Visual States (ZERO bleeding / colliding text) */}
      {!levelUnlocked ? (
        <div
          data-testid={`monster-race-lock-${ability.id}`}
          className="flex flex-col items-center justify-center gap-0.5 pointer-events-none text-amber-300/90"
        >
          <PadlockGlyph className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[7px] font-black font-mono-num leading-none tracking-tight">
            LV.{ability.unlockLevel}
          </span>
        </div>
      ) : (isPrep || onCooldown) && !isActive ? (
        <span className="text-[9.5px] font-black font-mono-num tabular-nums text-slate-100 pointer-events-none leading-none">
          {isPrep ? 'PREP' : `${formatCooldownSeconds(cooldownSec)}s`}
        </span>
      ) : (
        <div className="flex flex-col items-center justify-center pointer-events-none">
          <span style={{ color: !lowMana ? ability.accentColor : undefined }}>
            <MonsterRaceAbilityIcon ability={ability} className="w-3.5 h-3.5 shrink-0" />
          </span>
          <span
            className={`text-[7px] font-black font-mono-num tabular-nums leading-none mt-0.5 ${
              isActive ? 'text-white' : lowMana ? 'text-rose-400' : 'text-fuchsia-200'
            }`}
          >
            {isActive ? `${formatCooldownSeconds(activeRemainingSec)}s` : `${ability.manaCost}M`}
          </span>
        </div>
      )}
    </button>
  );
}

// ============================================================================
// Main Monster In-Match HUD (Mobile-First 9:16)
// ============================================================================

export interface MonsterMatchHUDProps {
  engine: GameEngine;
  hud: HudSnapshot;
  onAttack: () => void;
  onDodge?: () => void;
  onSyncHud: () => void;
}

export function MonsterMatchHUD({
  engine,
  hud,
  onAttack,
  onDodge,
  onSyncHud,
}: MonsterMatchHUDProps) {
  const [revision, setRevision] = useState(0);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopFeedback, setShopFeedback] = useState<string | null>(null);
  const [pendingShopBuyId, setPendingShopBuyId] = useState<MonsterSkillId | null>(null);
  const [pendingDraftPickId, setPendingDraftPickId] = useState<MonsterSkillId | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const skillEngine = engine.monsterSkillEngine;
  const raceEngine = engine.monsterRaceEngine;
  const raceDef = raceEngine.getRaceDefinition();
  const monster = engine.monster;
  const isPrep = hud.phase === 'PREP';
  const isPlaying = hud.mode === 'PLAYING';

  // Smooth 10Hz refresh while Mana is regenerating or any skill/race timer is running
  const hasRunningTimers =
    raceEngine.mana < raceEngine.maxMana ||
    raceEngine.getAbilityCooldown(0) > 0 ||
    raceEngine.getAbilityCooldown(1) > 0 ||
    raceEngine.getAbilityCooldown(2) > 0 ||
    raceEngine.hunterLeapTimer > 0 ||
    raceEngine.eclipseHowlTimer > 0 ||
    raceEngine.feralFuryTimer > 0 ||
    raceEngine.falseSkinTimer > 0 ||
    raceEngine.emeraldTeleportWindowTimer > 0 ||
    raceEngine.invisibilityTimer > 0 ||
    raceEngine.decoyShadow.active ||
    skillEngine.bloodCrystalHealCd > 0 ||
    skillEngine.shadowDashTimer > 0 ||
    skillEngine.bloodFrenzyTimer > 0 ||
    skillEngine.mapBlackoutTimer > 0 ||
    skillEngine.getSkillCooldown('king_of_night') > 0 ||
    skillEngine.getSkillCooldown('hellfire_emp') > 0 ||
    skillEngine.getSkillCooldown('summon_demons') > 0;

  useEffect(() => {
    if (!isPlaying || !hasRunningTimers) return;
    const id = window.setInterval(() => {
      setRevision((r) => (r + 1) % 10000);
    }, 100);
    return () => window.clearInterval(id);
  }, [isPlaying, hasRunningTimers]);

  // Clear pending draft replace selection when draft changes or closes
  const activeDraft = skillEngine.activeDraft;
  const draftKey = activeDraft
    ? `${activeDraft.triggerLevel}:${activeDraft.options.join(',')}`
    : '';
  useEffect(() => {
    setPendingDraftPickId(null);
  }, [draftKey]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const flashShopFeedback = (msg: string) => {
    setShopFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setShopFeedback(null);
      feedbackTimerRef.current = null;
    }, 2000);
  };

  const triggerImmediateRefresh = () => {
    setRevision((r) => (r + 1) % 10000);
    onSyncHud();
  };

  // Compute active skill buttons dynamically from MONSTER_SKILLS:
  // Always 2 Base Active Skills + any equipped Active Skills from slottedSkills
  const activeSkillDefs = useMemo(() => {
    const defs: MonsterSkillDefinition[] = [];
    for (const id of skillEngine.baseSkills) {
      const def = getMonsterSkillById(id);
      if (def && def.type === 'active') defs.push(def);
    }
    for (const id of skillEngine.slottedSkills) {
      const def = getMonsterSkillById(id);
      if (def && def.type === 'active') defs.push(def);
    }
    return defs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, hud, skillEngine.slottedSkills.length, skillEngine.slottedSkills.join(',')]);

  const passiveSkillDefs = useMemo(() => {
    const defs: MonsterSkillDefinition[] = [];
    for (const id of skillEngine.slottedSkills) {
      const def = getMonsterSkillById(id);
      if (def && def.type === 'passive') defs.push(def);
    }
    return defs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, hud, skillEngine.slottedSkills.length, skillEngine.slottedSkills.join(',')]);

  const slottedSkillDefs = useMemo(() => {
    const defs: MonsterSkillDefinition[] = [];
    for (const id of skillEngine.slottedSkills) {
      const def = getMonsterSkillById(id);
      if (def) defs.push(def);
    }
    return defs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, hud, skillEngine.slottedSkills.length, skillEngine.slottedSkills.join(',')]);

  // Action handlers
  const handleActivateSkill = (skillId: MonsterSkillId) => {
    const res = engine.activateMonsterSkill(skillId);
    if (res.ok) {
      triggerImmediateRefresh();
    }
  };

  const handleActivateRaceAbility = (slotIndex: 0 | 1 | 2) => {
    const res = engine.activateMonsterRaceAbility(slotIndex);
    if (res.ok) {
      triggerImmediateRefresh();
    }
  };

  const handleTeleportToVictim = () => {
    const res = engine.triggerEmeraldBaitTeleport();
    if (res.ok) {
      triggerImmediateRefresh();
    }
  };

  const handleBloodCrystalHeal = () => {
    const res = engine.useBloodCrystalHeal();
    if (res.ok) {
      triggerImmediateRefresh();
    } else if (res.reason) {
      flashShopFeedback(res.reason);
    }
  };

  const handleShopBuyClick = (skillId: MonsterSkillId) => {
    const def = getMonsterSkillById(skillId);
    if (!def) return;
    if (skillEngine.hasSkill(skillId)) return;
    if (skillEngine.bloodCrystals < def.crystalCost) {
      flashShopFeedback(`Need ${def.crystalCost} Blood Crystals`);
      return;
    }

    if (skillEngine.isSlotsFull()) {
      setPendingShopBuyId(skillId);
      return;
    }

    const res: MonsterSkillActionResult = engine.buyMonsterSkillWithCrystals(skillId);
    if (res.ok) {
      setPendingShopBuyId(null);
      flashShopFeedback(`Equipped ${def.name}`);
      triggerImmediateRefresh();
    } else if (res.requiresReplace) {
      setPendingShopBuyId(skillId);
    } else if (res.reason) {
      flashShopFeedback(res.reason);
    }
  };

  const handleConfirmShopReplace = (replaceSkillId: MonsterSkillId) => {
    if (!pendingShopBuyId) return;
    const def = getMonsterSkillById(pendingShopBuyId);
    const res = engine.buyMonsterSkillWithCrystals(pendingShopBuyId, replaceSkillId);
    if (res.ok) {
      setPendingShopBuyId(null);
      flashShopFeedback(`Swapped in ${def?.name ?? pendingShopBuyId}`);
      triggerImmediateRefresh();
    } else if (res.reason) {
      flashShopFeedback(res.reason);
    }
  };

  const handleDraftCardClick = (skillId: MonsterSkillId) => {
    if (!activeDraft) return;
    if (skillEngine.isSlotsFull() || activeDraft.requiresReplace) {
      setPendingDraftPickId(skillId);
      return;
    }
    const res = engine.selectMonsterDraftSkill(skillId);
    if (res.ok) {
      setPendingDraftPickId(null);
      triggerImmediateRefresh();
    } else if (res.requiresReplace) {
      setPendingDraftPickId(skillId);
    }
  };

  const handleConfirmDraftReplace = (replaceSkillId: MonsterSkillId) => {
    if (!pendingDraftPickId) return;
    const res = engine.selectMonsterDraftSkill(pendingDraftPickId, replaceSkillId);
    if (res.ok) {
      setPendingDraftPickId(null);
      triggerImmediateRefresh();
    }
  };

  const handleSkipDraft = () => {
    engine.skipMonsterDraft();
    setPendingDraftPickId(null);
    triggerImmediateRefresh();
  };

  const crystals = skillEngine.bloodCrystals;
  const healCd = skillEngine.bloodCrystalHealCd;
  const isMonsterFullHp = Boolean(monster && monster.hp >= monster.maxHp);
  const canHeal = isPlaying && crystals >= BLOOD_CRYSTAL_HEAL_COST && healCd <= 0 && !isMonsterFullHp;
  const healCdFrac = healCd > 0 ? Math.max(0, Math.min(1, healCd / BLOOD_CRYSTAL_HEAL_COOLDOWN_SEC)) : 0;

  // Check if player can afford any unowned shop skill
  const canAffordAnyShopSkill = MONSTER_CODEX_TIERS.some((tier) =>
    getMonsterSkillsByTier(tier).some(
      (sk) => !skillEngine.hasSkill(sk.id) && crystals >= sk.crystalCost,
    ),
  );

  // Slotted draft/crystal active skills sit above the Mana bar; the 3 Race Abilities replace the old 2 base buttons
  const slottedActives = activeSkillDefs.filter((s) => s.tier !== 'base');
  const compactSkillBtns = slottedActives.length >= 2;

  const getActiveTimerForSkill = (id: string): number => {
    if (id === 'king_of_night') return skillEngine.mapBlackoutTimer;
    return 0;
  };

  const getActiveTimerForRaceAbility = (id: MonsterRaceAbilityId): number => {
    if (id === 'hunter_leap') return raceEngine.hunterLeapTimer;
    if (id === 'eclipse_howl') return raceEngine.eclipseHowlTimer;
    if (id === 'feral_fury') return raceEngine.feralFuryTimer;
    if (id === 'false_skin') return raceEngine.falseSkinTimer;
    if (id === 'decoy_shadow') return Math.max(raceEngine.invisibilityTimer, raceEngine.decoyShadow.remainingSec);
    return 0;
  };

  const currentMana = Math.max(0, Math.min(raceEngine.maxMana, raceEngine.mana));
  const manaPct = Math.round((currentMana / Math.max(1, raceEngine.maxMana)) * 100);
  const canTeleportVictim =
    isPlaying &&
    raceEngine.emeraldTeleportWindowTimer > 0 &&
    raceEngine.emeraldTeleportTargetId !== null;

  return (
    <div
      data-testid="monster-match-hud"
      className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-end px-2 pb-2.5"
    >
      {/* ================================================================== */}
      {/* 1. COMPACT 2-CARD LEVEL-UP DRAFT MODAL                             */}
      {/* ================================================================== */}
      {isPlaying && activeDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Level ${activeDraft.triggerLevel} Monster Skill Draft`}
          data-testid="monster-draft-modal"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center px-3 bg-[#04060d]/72 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-[342px] rounded-2xl border border-rose-500/55 bg-[#0b0e18]/98 p-3 shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col gap-2.5">
            {/* Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9.5px] font-black uppercase tracking-[0.14em] text-rose-400">
                  Level {activeDraft.triggerLevel} Evolution Draft
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <h2 className="font-display text-lg font-bold tracking-[0.06em] text-white leading-none">
                    CHOOSE 1 SKILL
                  </h2>
                  <span className="text-[10px] font-extrabold font-mono-num tabular-nums text-slate-400">
                    SLOTS {skillEngine.slottedSkills.length}/{skillEngine.slotCap}
                  </span>
                </div>
              </div>
              <button
                type="button"
                tabIndex={-1}
                data-testid="monster-draft-skip-btn"
                onClick={handleSkipDraft}
                className="min-h-[36px] px-2.5 rounded-lg border border-white/15 bg-slate-900 hover:bg-slate-800 text-[10px] font-extrabold uppercase tracking-wider text-slate-300 cursor-pointer active:scale-95 transition-transform shrink-0"
              >
                Skip
              </button>
            </div>

            {/* 2-Card Draft Offer OR Replace Slot Picker */}
            {!pendingDraftPickId ? (
              <div className="grid grid-cols-2 gap-2">
                {activeDraft.options.map((skillId) => {
                  const def = MONSTER_SKILLS[skillId];
                  const tStyle = TIER_STYLES[def.tier];
                  return (
                    <button
                      key={skillId}
                      type="button"
                      tabIndex={-1}
                      data-testid={`monster-draft-card-${skillId}`}
                      onClick={() => handleDraftCardClick(skillId)}
                      className={`flex flex-col justify-between gap-2 text-left rounded-xl border-2 p-2.5 min-h-[146px] cursor-pointer active:scale-[0.97] transition-transform ${tStyle.cardBorder} ${tStyle.cardBg} hover:brightness-115`}
                    >
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <div className={`w-8 h-8 rounded-lg border ${tStyle.cardBorder} bg-black/35 flex items-center justify-center shrink-0`}>
                            <MonsterSkillIcon skill={def} className={`w-4 h-4 ${tStyle.accentText}`} />
                          </div>
                          <div className="text-right leading-tight">
                            <div className={`text-[8.5px] font-black uppercase tracking-[0.12em] ${tStyle.accentText}`}>
                              {tStyle.label}
                            </div>
                            <div className="text-[8px] font-bold font-mono-num uppercase text-slate-400">
                              {def.type === 'active' ? `ACT · ${def.cooldownSec}s` : 'PASSIVE'}
                            </div>
                          </div>
                        </div>

                        <div className="text-[12px] font-extrabold text-white leading-tight">
                          {def.name}
                        </div>
                        <p className="text-[10px] text-slate-300 leading-snug">
                          {def.description}
                        </p>
                      </div>

                      <div className="pt-1 border-t border-white/10 flex items-center justify-between text-[9.5px] font-extrabold uppercase tracking-wider">
                        <span className={tStyle.accentText}>
                          {skillEngine.isSlotsFull() ? 'Replace Slot' : 'Equip'}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">→</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              (() => {
                const incoming = MONSTER_SKILLS[pendingDraftPickId];
                const incomingStyle = TIER_STYLES[incoming.tier];
                return (
                  <div data-testid="monster-draft-replace-picker" className="flex flex-col gap-2">
                    <div className={`rounded-xl border ${incomingStyle.cardBorder} ${incomingStyle.cardBg} px-2.5 py-2 flex items-center justify-between gap-2`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <MonsterSkillIcon skill={incoming} className={`w-4 h-4 ${incomingStyle.accentText} shrink-0`} />
                        <div className="min-w-0">
                          <div className="text-[11px] font-extrabold text-white truncate">
                            Slots Full ({skillEngine.slotCap}/{skillEngine.slotCap}) · Equip {incoming.name}
                          </div>
                          <div className="text-[9.5px] text-slate-300">
                            Tap an equipped skill below to replace it
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setPendingDraftPickId(null)}
                        className="min-h-[32px] px-2 rounded-lg border border-white/15 bg-black/40 text-[9.5px] font-extrabold text-slate-200 cursor-pointer shrink-0"
                      >
                        Back
                      </button>
                    </div>

                    <div className="flex flex-col gap-1.5 max-h-[210px] overflow-y-auto">
                      {slottedSkillDefs.map((slotted) => {
                        const sStyle = TIER_STYLES[slotted.tier];
                        return (
                          <button
                            key={slotted.id}
                            type="button"
                            tabIndex={-1}
                            data-testid={`monster-draft-replace-${slotted.id}`}
                            onClick={() => handleConfirmDraftReplace(slotted.id as MonsterSkillId)}
                            className={`min-h-[46px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border ${sStyle.cardBorder} ${sStyle.cardBg} text-left cursor-pointer active:scale-[0.98] transition-transform`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <MonsterSkillIcon skill={slotted} className={`w-4 h-4 ${sStyle.accentText} shrink-0`} />
                              <div className="min-w-0 leading-tight">
                                <div className="text-[11px] font-extrabold text-white truncate">
                                  {slotted.name}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {sStyle.label} · {slotted.type.toUpperCase()}
                                </div>
                              </div>
                            </div>
                            <span className="text-[9.5px] font-black uppercase tracking-wider text-rose-300 shrink-0">
                              Replace
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. CRYSTAL SKILL SHOP DRAWER (Common 1 / Rare 2 / Legendary 4)     */}
      {/* ================================================================== */}
      {isPlaying && shopOpen && !activeDraft && (
        <div
          role="dialog"
          aria-label="Blood Crystal Skill Shop"
          data-testid="monster-crystal-shop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto mb-2 rounded-2xl border border-rose-500/45 bg-[#0a0e19]/97 p-2.5 shadow-[0_-12px_36px_rgba(0,0,0,0.88)] flex flex-col gap-2 max-h-[54vh]"
        >
          {/* Shop Header */}
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <BloodCrystalGlyph className="w-4 h-4 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-[11.5px] font-black tracking-wide text-white truncate">
                  BLOOD CRYSTAL SHOP
                </div>
                <div className="text-[9.5px] font-mono-num tabular-nums text-slate-400">
                  {crystals} Crystals · Slots {skillEngine.slottedSkills.length}/{skillEngine.slotCap}
                </div>
              </div>
            </div>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Close Crystal Skill Shop"
              onClick={() => {
                setShopOpen(false);
                setPendingShopBuyId(null);
              }}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/16 text-slate-200 text-xs font-black flex items-center justify-center cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>

          {shopFeedback && (
            <div className="text-[10px] font-extrabold text-amber-300 px-1">
              {shopFeedback}
            </div>
          )}

          {/* Replace Slot Picker inside Shop when slots are full */}
          {pendingShopBuyId ? (
            (() => {
              const incoming = MONSTER_SKILLS[pendingShopBuyId];
              const incomingStyle = TIER_STYLES[incoming.tier];
              return (
                <div data-testid="monster-shop-replace-picker" className="flex flex-col gap-1.5 overflow-y-auto">
                  <div className={`rounded-xl border ${incomingStyle.cardBorder} ${incomingStyle.cardBg} px-2.5 py-2 flex items-center justify-between gap-2`}>
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold text-white truncate">
                        Buy {incoming.name} ({incoming.crystalCost}C) — Pick Slot to Replace
                      </div>
                      <div className="text-[9.5px] text-slate-300">
                        All {skillEngine.slotCap} slots are occupied
                      </div>
                    </div>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setPendingShopBuyId(null)}
                      className="min-h-[32px] px-2 rounded-lg border border-white/15 bg-black/40 text-[9.5px] font-extrabold text-slate-200 cursor-pointer shrink-0"
                    >
                      Cancel
                    </button>
                  </div>

                  {slottedSkillDefs.map((slotted) => {
                    const sStyle = TIER_STYLES[slotted.tier];
                    return (
                      <button
                        key={slotted.id}
                        type="button"
                        tabIndex={-1}
                        data-testid={`monster-shop-replace-${slotted.id}`}
                        onClick={() => handleConfirmShopReplace(slotted.id as MonsterSkillId)}
                        className={`min-h-[46px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border ${sStyle.cardBorder} ${sStyle.cardBg} text-left cursor-pointer active:scale-[0.98] transition-transform`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <MonsterSkillIcon skill={slotted} className={`w-4 h-4 ${sStyle.accentText} shrink-0`} />
                          <div className="min-w-0 leading-tight">
                            <div className="text-[11px] font-extrabold text-white truncate">
                              {slotted.name}
                            </div>
                            <div className="text-[9px] text-slate-400">
                              {sStyle.label} · {slotted.type.toUpperCase()}
                            </div>
                          </div>
                        </div>
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-rose-300 shrink-0">
                          Swap ({incoming.crystalCost}C)
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()
          ) : (
            <div className="overflow-y-auto flex flex-col gap-2.5 pr-0.5">
              {MONSTER_CODEX_TIERS.map((tier) => {
                const tStyle = TIER_STYLES[tier];
                const tierSkills = getMonsterSkillsByTier(tier);
                const tierCost = tierSkills[0]?.crystalCost ?? 1;
                return (
                  <div key={tier} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between px-0.5">
                      <span className={`text-[9.5px] font-black uppercase tracking-[0.14em] ${tStyle.accentText}`}>
                        {tStyle.label} TIER
                      </span>
                      <span className="text-[9.5px] font-extrabold font-mono-num tabular-nums text-rose-300">
                        {tierCost} {tierCost === 1 ? 'CRYSTAL' : 'CRYSTALS'}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      {tierSkills.map((sk) => {
                        const owned = skillEngine.hasSkill(sk.id);
                        const canAfford = crystals >= sk.crystalCost;
                        return (
                          <div
                            key={sk.id}
                            className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl border ${
                              owned
                                ? 'border-emerald-500/35 bg-emerald-950/20'
                                : `${tStyle.cardBorder} ${tStyle.cardBg}`
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <div className="w-7 h-7 rounded-lg bg-black/35 border border-white/10 flex items-center justify-center shrink-0">
                                <MonsterSkillIcon skill={sk} className={`w-4 h-4 ${tStyle.accentText}`} />
                              </div>
                              <div className="min-w-0 flex-1 leading-tight">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-extrabold text-white truncate">
                                    {sk.name}
                                  </span>
                                  <span className="text-[8.5px] font-bold uppercase text-slate-400 shrink-0">
                                    {sk.type === 'active' ? `${sk.cooldownSec}s` : 'PASSIVE'}
                                  </span>
                                </div>
                                <div className="text-[9px] text-slate-300/90 leading-snug line-clamp-2">
                                  {sk.description}
                                </div>
                              </div>
                            </div>

                            {owned ? (
                              <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-400 px-2 shrink-0">
                                OWNED
                              </span>
                            ) : (
                              <button
                                type="button"
                                tabIndex={-1}
                                data-testid={`monster-shop-buy-${sk.id}`}
                                disabled={!canAfford}
                                onClick={() => handleShopBuyClick(sk.id as MonsterSkillId)}
                                className={`min-h-[38px] min-w-[60px] px-2 rounded-lg text-[10px] font-black font-mono-num tabular-nums uppercase tracking-wide shrink-0 transition-transform ${
                                  canAfford
                                    ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer active:scale-95'
                                    : 'bg-slate-900 text-slate-500 border border-white/10 cursor-not-allowed'
                                }`}
                              >
                                {skillEngine.isSlotsFull() ? `SWAP ${sk.crystalCost}C` : `BUY ${sk.crystalCost}C`}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* 3. BOTTOM THUMB-ZONE ROW: LEFT CRYSTAL/HEAL/SHOP + RIGHT SKILLS    */}
      {/* ================================================================== */}
      <div className="flex items-end justify-between gap-1.5 w-full">
        {/* BOTTOM-LEFT: Compact Crystal Counter + Quick HEAL & SHOP Pills */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto flex flex-col items-start gap-1.5 shrink-0"
        >
          {/* Equipped Passive Icons (clean compact strip above pills when owned) */}
          {passiveSkillDefs.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap" aria-label="Equipped passive skills">
              {passiveSkillDefs.map((sk) => {
                const tStyle = TIER_STYLES[sk.tier];
                return (
                  <div
                    key={sk.id}
                    title={`${sk.name}: ${sk.description}`}
                    className={`w-6 h-6 rounded-md border ${tStyle.cardBorder} ${tStyle.cardBg} flex items-center justify-center`}
                  >
                    <MonsterSkillIcon skill={sk} className={`w-3.5 h-3.5 ${tStyle.accentText}`} />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-1">
            {/* Compact Crystal Counter Pill */}
            <div
              title="Blood Crystals"
              className="h-9 px-2 rounded-full border border-rose-500/45 bg-[#160812]/94 flex items-center gap-1 shadow-[0_4px_12px_rgba(0,0,0,0.65)] shrink-0"
            >
              <BloodCrystalGlyph className="w-3.5 h-3.5 shrink-0" />
              <span
                data-testid="monster-crystal-count"
                className="text-[11px] font-black font-mono-num tabular-nums text-rose-100 leading-none"
              >
                {crystals}
              </span>
            </div>

            {/* Quick HEAL Pill (+30% HP, 1 Crystal, 8s CD) */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="monster-crystal-heal-btn"
              title="Spend 1 Blood Crystal to heal +30% HP"
              disabled={!canHeal}
              onClick={(e) => {
                e.stopPropagation();
                handleBloodCrystalHeal();
                e.currentTarget.blur();
              }}
              className={`relative h-9 px-2.5 rounded-full border flex items-center gap-1 overflow-hidden transition-transform shrink-0 ${
                canHeal
                  ? 'bg-[#0a241b]/95 border-emerald-400/80 text-emerald-100 cursor-pointer active:scale-95 shadow-[0_4px_12px_rgba(16,185,129,0.28)]'
                  : 'bg-[#090d16]/92 border-white/14 text-slate-400 cursor-not-allowed'
              }`}
            >
              <HealCrossGlyph
                className={`w-3.5 h-3.5 shrink-0 ${canHeal ? 'text-emerald-400' : 'text-slate-500'}`}
              />
              <span className="text-[9.5px] font-black tracking-wide leading-none whitespace-nowrap">
                {healCd > 0 ? `${Math.ceil(healCd)}s` : 'HEAL'}
              </span>
              {healCd > 0 && (
                <div
                  className="absolute bottom-0 left-0 h-0.5 bg-emerald-400"
                  style={{ width: `${Math.round(healCdFrac * 100)}%` }}
                />
              )}
            </button>

            {/* Quick SHOP Pill */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="monster-crystal-shop-toggle"
              onClick={(e) => {
                e.stopPropagation();
                setShopOpen((prev) => !prev);
                setPendingShopBuyId(null);
                e.currentTarget.blur();
              }}
              className={`relative h-9 px-2.5 rounded-full border flex items-center gap-1 cursor-pointer active:scale-95 transition-transform shadow-[0_4px_12px_rgba(0,0,0,0.65)] shrink-0 ${
                shopOpen
                  ? 'bg-rose-950/95 border-rose-400 text-white'
                  : canAffordAnyShopSkill
                    ? 'bg-[#1f0a15]/95 border-rose-400/85 text-rose-100'
                    : 'bg-[#090d16]/92 border-rose-500/40 text-slate-200'
              }`}
            >
              {canAffordAnyShopSkill && !shopOpen && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" aria-hidden="true" />
              )}
              <span className="text-[9.5px] font-black tracking-wider uppercase leading-none whitespace-nowrap">
                {shopOpen ? 'CLOSE' : 'SHOP'}
              </span>
            </button>
          </div>
        </div>

        {/* BOTTOM-RIGHT: Slim Mana Bar directly above 3 Circular Race Buttons + Large Tactile CLAW */}
        <div
          data-testid="monster-skill-cluster"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto flex flex-col items-end gap-1.5 shrink-0"
        >
          {/* Pulsing Doppelganger Emerald Bait Teleport Quick-Button (3s window) */}
          {canTeleportVictim && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="monster-teleport-victim-btn"
              onClick={(e) => {
                e.stopPropagation();
                handleTeleportToVictim();
                e.currentTarget.blur();
              }}
              className="animate-pulse min-h-[34px] px-2.5 py-1 rounded-full border-2 border-emerald-300 bg-gradient-to-r from-[#1a0b2e] via-[#4c1d95] to-[#065f46] text-white shadow-[0_0_18px_rgba(52,211,153,0.6)] flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
            >
              <TeleportBlinkGlyph className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="text-[9.5px] font-black tracking-wider uppercase whitespace-nowrap">
                TELEPORT {raceEngine.emeraldTeleportWindowTimer.toFixed(1)}s
              </span>
            </button>
          )}

          {/* Optional Slotted Draft/Crystal Active Skills + Ergonomic Monster DODGE button */}
          <div className="flex items-center justify-end gap-1.5">
            {slottedActives.map((sk) => (
              <ActiveSkillTouchButton
                key={sk.id}
                skill={sk}
                cooldownSec={skillEngine.getSkillCooldown(sk.id as MonsterSkillId)}
                activeRemainingSec={getActiveTimerForSkill(sk.id)}
                locked={isPrep}
                compact={compactSkillBtns}
                onActivate={handleActivateSkill}
              />
            ))}

            {!isPrep && (() => {
              const mHud = hud.monster;
              const cd = mHud?.dodgeCd ?? 0;
              const maxCd = Math.max(0.1, mHud?.dodgeMaxCd ?? 2.1);
              const ready = cd <= 0.02;
              const pct = ready ? 1 : Math.max(0, 1 - cd / maxCd);
              const circ = 2 * Math.PI * 19;
              const threatPulse = ready && Boolean(mHud?.incomingThreat);
              const counterActive = (mHud?.perfectBuffT ?? 0) > 0;
              return (
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="monster-dodge-btn"
                  aria-label="Monster Evade Dash"
                  disabled={!ready}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (ready) onDodge?.();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.blur();
                  }}
                  className={`relative w-[46px] h-[46px] rounded-full border-2 flex flex-col items-center justify-center transition-transform shrink-0 shadow-[0_6px_16px_rgba(0,0,0,0.72)] ${
                    threatPulse
                      ? 'bg-[#7c2d12] border-amber-300 text-white cursor-pointer active:scale-90 animate-pulse shadow-[0_0_20px_rgba(251,191,36,0.75)]'
                      : counterActive && ready
                        ? 'bg-[#4c1d95] border-amber-300 text-amber-100 cursor-pointer active:scale-90 shadow-[0_0_18px_rgba(251,191,36,0.55)]'
                        : ready
                          ? 'bg-[#1c0c18]/95 hover:bg-[#2d1024] border-amber-400/80 text-amber-100 cursor-pointer active:scale-90'
                          : 'bg-[#0f0812]/88 border-white/15 text-slate-400 opacity-75 cursor-not-allowed'
                  }`}
                >
                  <svg
                    viewBox="0 0 44 44"
                    className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="22"
                      cy="22"
                      r="19"
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="2.8"
                    />
                    <circle
                      cx="22"
                      cy="22"
                      r="19"
                      fill="none"
                      stroke={threatPulse ? '#fde047' : '#fbbf24'}
                      strokeWidth="2.8"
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
                    className="w-3.5 h-3.5 text-amber-300"
                    aria-hidden="true"
                  >
                    <path d="M5 12h11" />
                    <path d="M12 6l6 6-6 6" />
                    <path d="M3 8h4" />
                    <path d="M3 16h4" />
                  </svg>
                  <span className="text-[7px] font-black tracking-[0.06em] leading-none mt-0.5 font-mono-num">
                    {ready ? (threatPulse ? 'EVADE!' : 'DODGE') : `${cd.toFixed(1)}s`}
                  </span>
                </button>
              );
            })()}
          </div>

          {/* Slim Mana Bar directly above the 3 Race Buttons + CLAW */}
          <div
            data-testid="monster-mana-bar"
            className="w-[192px] px-2 py-1 rounded-lg border border-fuchsia-500/45 bg-[#0d0714]/94 shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center justify-between gap-2 text-[8px] font-black tracking-[0.06em] uppercase leading-none">
              <span className="text-fuchsia-300 truncate">{raceDef.name}</span>
              <span
                data-testid="monster-mana-value"
                className="font-mono-num tabular-nums text-rose-200 shrink-0"
              >
                {Math.floor(currentMana)}/{raceEngine.maxMana}
              </span>
            </div>
            <div className="relative mt-1 h-1.5 rounded-full bg-[#1f0c1d] overflow-hidden border border-rose-900/70">
              <div
                className="h-full bg-gradient-to-r from-[#dc2626] via-[#c026d3] to-[#7c3aed] transition-[width] duration-100"
                style={{ width: `${manaPct}%` }}
              />
              <span className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-black/45" />
              <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/45" />
              <span className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-black/45" />
            </div>
          </div>

          {/* Primary Row: 3 Clean Circular Race Buttons + Large Tactile CLAW Button */}
          <div className="flex items-end justify-end gap-1.5">
            {raceDef.abilities.map((ability) => (
              <RaceAbilityTouchButton
                key={ability.id}
                ability={ability}
                currentMana={currentMana}
                cooldownSec={raceEngine.getAbilityCooldown(ability.slotIndex)}
                activeRemainingSec={getActiveTimerForRaceAbility(ability.id)}
                levelUnlocked={raceEngine.isAbilityUnlocked(ability.slotIndex)}
                isPrep={isPrep}
                onActivate={handleActivateRaceAbility}
              />
            ))}

            <button
              type="button"
              tabIndex={-1}
              data-testid="monster-claw-btn"
              aria-label="Claw Attack"
              onClick={(e) => {
                e.stopPropagation();
                onAttack();
                e.currentTarget.blur();
              }}
              className={`w-[54px] h-[54px] rounded-full border-2 text-white flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-92 transition-transform shrink-0 ${
                (hud.monster?.perfectBuffT ?? 0) > 0
                  ? 'border-amber-300 bg-[#ca8a04] hover:bg-[#eab308] shadow-[0_0_24px_rgba(251,191,36,0.75)]'
                  : 'border-rose-400 bg-[#b91538] hover:bg-[#d61a43] shadow-[0_8px_22px_rgba(225,29,72,0.55)]'
              }`}
            >
              <ClawGlyph className="w-5 h-5" />
              <span className="text-[7.5px] font-black tracking-[0.1em] leading-none">
                {(hud.monster?.perfectBuffT ?? 0) > 0 ? 'CRIT!' : 'CLAW'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// King of the Night Blackout Overlay (Survivor View ONLY)
// ============================================================================

export interface KingOfNightBlackoutOverlayProps {
  engine: GameEngine;
  renderer: Renderer25D;
  playerRole: HudSnapshot['playerRole'];
  mode: HudSnapshot['mode'];
  /** Reactive trigger ticked by parent HUD snapshots so overlay mounts promptly on cast */
  hudPulse: number;
}

/**
 * Renders an intense smooth darkness shroud over the Canvas when `mapBlackoutTimer > 0`
 * and the local player is a Survivor, restricting vision to a tiny aperture around their
 * character until the 6s timer ends (with a brief warning flash when triggered).
 * Monster player vision is completely unaffected (returns null).
 */
export function KingOfNightBlackoutOverlay({
  engine,
  renderer,
  playerRole,
  mode,
  hudPulse,
}: KingOfNightBlackoutOverlayProps) {
  const darknessRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const warningTextRef = useRef<HTMLDivElement | null>(null);
  const wasActiveRef = useRef(false);
  const flashStartMsRef = useRef<number>(0);

  const isSurvivorPlaying = mode === 'PLAYING' && playerRole === 'survivor';
  const blackoutRemaining = isSurvivorPlaying ? engine.mapBlackoutTimer : 0;
  const isActive = isSurvivorPlaying && blackoutRemaining > 0;

  useEffect(() => {
    if (!isActive) {
      wasActiveRef.current = false;
      return;
    }

    if (!wasActiveRef.current) {
      wasActiveRef.current = true;
      flashStartMsRef.current = performance.now();
    }

    let rafId = 0;

    const updateFrame = () => {
      const rem = engine.mapBlackoutTimer;
      const darkEl = darknessRef.current;
      const flashEl = flashRef.current;
      const warnEl = warningTextRef.current;

      if (rem <= 0 || engine.mode !== 'PLAYING' || engine.playerRole !== 'survivor') {
        if (darkEl) darkEl.style.opacity = '0';
        if (flashEl) flashEl.style.opacity = '0';
        if (warnEl) warnEl.style.opacity = '0';
        return;
      }

      // Compute Survivor screen position in viewport percentages (0..100%)
      const pSurv = engine.getPlayerSurvivor();
      const cam = renderer.cam;
      let cxPct = 50;
      let cyPct = 50;
      if (pSurv && pSurv.alive) {
        const sx = (pSurv.x - cam.x) * cam.zoom + Config.VIEW_W / 2;
        const sy = (pSurv.y - cam.y) * cam.zoom + Config.VIEW_H / 2;
        cxPct = Math.max(-10, Math.min(110, (sx / Config.VIEW_W) * 100));
        cyPct = Math.max(-10, Math.min(110, (sy / Config.VIEW_H) * 100));
      }

      // Tight vision radius around survivor with subtle atmospheric breath
      const now = performance.now();
      const elapsedSec = (now - flashStartMsRef.current) / 1000;
      const breath = Math.sin(now * 0.011) * 1.4;
      const innerR = Math.max(26, 36 * cam.zoom + breath);
      const outerR = Math.max(54, 72 * cam.zoom + breath * 1.5);

      // Smooth fade-in (0.22s) and fade-out (last 0.55s)
      const fadeIn = Math.min(1, elapsedSec / 0.22);
      const fadeOut = rem < 0.55 ? Math.max(0, rem / 0.55) : 1;
      const alpha = Math.min(fadeIn, fadeOut);

      if (darkEl) {
        darkEl.style.opacity = alpha.toFixed(3);
        darkEl.style.background = `radial-gradient(circle at ${cxPct.toFixed(2)}% ${cyPct.toFixed(2)}%, rgba(2,3,8,0.06) 0px, rgba(2,3,8,0.22) ${innerR.toFixed(1)}px, rgba(2,3,8,0.96) ${outerR.toFixed(1)}px, rgba(1,2,6,0.985) 100%)`;
      }

      // Brief warning flash on trigger (~0.85s)
      const flashDuration = 0.85;
      if (elapsedSec < flashDuration) {
        const t = elapsedSec / flashDuration;
        const pulse = Math.sin(t * Math.PI);
        if (flashEl) flashEl.style.opacity = (pulse * 0.58).toFixed(3);
        if (warnEl) warnEl.style.opacity = Math.min(1, pulse * 1.6).toFixed(3);
      } else {
        if (flashEl) flashEl.style.opacity = '0';
        if (warnEl) warnEl.style.opacity = '0';
      }

      rafId = requestAnimationFrame(updateFrame);
    };

    rafId = requestAnimationFrame(updateFrame);
    return () => cancelAnimationFrame(rafId);
  }, [isActive, engine, renderer, hudPulse]);

  // Monster player vision is completely unaffected
  if (!isActive) return null;

  return (
    <div
      data-testid="king-of-night-blackout-overlay"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {/* Intense Radial Darkness Shroud restricting Survivor vision to tiny character radius */}
      <div
        ref={darknessRef}
        className="absolute inset-0 will-change-[opacity]"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle at 50% 50%, rgba(2,3,8,0.08) 0px, rgba(2,3,8,0.96) 72px, rgba(1,2,6,0.985) 100%)',
        }}
      />

      {/* Brief Crimson-Violet Warning Edge Flash when King of Night triggers */}
      <div
        ref={flashRef}
        className="absolute inset-0 will-change-[opacity]"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle at 50% 50%, rgba(124,58,237,0) 35%, rgba(168,85,247,0.5) 78%, rgba(225,29,72,0.75) 100%)',
        }}
      />

      {/* Brief Trigger Alert Caption */}
      <div
        ref={warningTextRef}
        className="absolute top-[112px] inset-x-4 flex justify-center will-change-[opacity]"
        style={{ opacity: 0 }}
      >
        <div className="px-3 py-1.5 rounded-lg border border-violet-400/80 bg-[#130824]/92 text-center shadow-[0_8px_24px_rgba(124,58,237,0.5)]">
          <div className="font-display text-sm font-bold tracking-[0.16em] text-violet-200 leading-none">
            KING OF THE NIGHT
          </div>
          <div className="text-[9.5px] font-bold tracking-wider uppercase text-rose-300 mt-0.5">
            Darkness Descends · 6s
          </div>
        </div>
      </div>
    </div>
  );
}
