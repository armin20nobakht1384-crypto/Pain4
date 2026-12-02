import React from 'react';

export function TitleEmblem() {
  return (
    <svg
      viewBox="0 0 360 132"
      className="w-full max-w-[330px] mx-auto drop-shadow-[0_6px_18px_rgba(0,0,0,0.92)]"
      role="img"
      aria-label="YOU'RE NOT ALONE"
    >
      <defs>
        <filter id="crimsonGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Subtle ritual crest linework */}
      <g opacity="0.55" stroke="#e63946" strokeWidth="1.2" fill="none">
        <line x1="28" y1="18" x2="128" y2="18" />
        <line x1="232" y1="18" x2="332" y2="18" />
        <circle cx="180" cy="18" r="10" stroke="#f5b942" strokeWidth="1.4" />
        <polygon points="180,10 187,23 173,23" stroke="#e63946" strokeWidth="1.2" />
      </g>

      <text
        x="180"
        y="74"
        textAnchor="middle"
        fontFamily="Oswald, system-ui, sans-serif"
        fontWeight="700"
        fontSize="50"
        letterSpacing="3"
        stroke="#06080f"
        strokeWidth="6"
        paintOrder="stroke fill"
        fill="#f8fafc"
      >
        YOU&apos;RE{' '}
        <tspan fill="#ff2a55" filter="url(#crimsonGlow)">
          NOT
        </tspan>
      </text>

      <text
        x="180"
        y="120"
        textAnchor="middle"
        fontFamily="Oswald, system-ui, sans-serif"
        fontWeight="700"
        fontSize="52"
        letterSpacing="8"
        stroke="#06080f"
        strokeWidth="6"
        paintOrder="stroke fill"
        fill="#f8fafc"
      >
        ALONE
      </text>
    </svg>
  );
}

interface IconProps {
  className?: string;
}

export function EyeIcon({ className = 'w-6 h-6' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
      <circle cx="12" cy="12" r="3.2" />
    </svg>
  );
}

export function ShieldIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6l7-3z" />
    </svg>
  );
}

export function SkullIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3a7 7 0 0 0-7 7c0 2.5 1.2 4.4 3 5.5V19h8v-3.5c1.8-1.1 3-3 3-5.5a7 7 0 0 0-7-7z" />
      <circle cx="9.5" cy="10.5" r="1.2" fill="currentColor" />
      <circle cx="14.5" cy="10.5" r="1.2" fill="currentColor" />
      <path d="M10 19v-2.5M14 19v-2.5" />
    </svg>
  );
}

export function SoundOnIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 5.5a9.5 9.5 0 0 1 0 13" />
    </svg>
  );
}

export function SoundOffIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

export function PauseIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
      <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
    </svg>
  );
}

export function DoorIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <circle cx="15" cy="12" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function BedIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 7v11M21 18v-6a3 3 0 0 0-3-3H3" />
      <path d="M3 14h18" />
      <rect x="6" y="9" width="4" height="3" rx="0.8" />
    </svg>
  );
}

export function CrosshairIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <line x1="12" y1="2" x2="12" y2="6" />
      <line x1="12" y1="18" x2="12" y2="22" />
      <line x1="2" y1="12" x2="6" y2="12" />
      <line x1="18" y1="12" x2="22" y2="12" />
    </svg>
  );
}

export function SunIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

export function HomeIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 11l9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </svg>
  );
}

export function RoarIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="9" cy="12" r="3" />
      <path d="M14.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}

export function FrenzyIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3c2 3.5 5 5.5 5 9.5a5 5 0 0 1-10 0c0-2 .8-3.8 2-5.2.3 1.5 1.3 2.2 2 2.2 0-2.5-.5-4.5 1-6.5z" />
    </svg>
  );
}

export function DashIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 8h11a3 3 0 1 0-3-3" />
      <path d="M2 12h16a3 3 0 1 1-3 3" />
      <path d="M6 16h7" />
    </svg>
  );
}

export function ClawIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M5 19C7 12 11 7 18 4" />
      <path d="M9 20C11 14 14 10 20 8" />
      <path d="M3 14C5 9 8 6 13 4" />
    </svg>
  );
}

export function WrenchIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

export function PrinterIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M7 10h.01M17 14h.01" />
    </svg>
  );
}

export function TurretIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="10" cy="13" r="4.5" />
      <path d="M14 11l6-3M14.5 13H21M7 17.5L5 21M13 17.5L15 21" />
    </svg>
  );
}

export function FrostIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 2v20M4.93 7l14.14 10M19.07 7L4.93 17" />
      <path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5" />
    </svg>
  );
}

export function DroneIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="8" y="9" width="8" height="6" rx="2.5" />
      <path d="M3 7h5M16 7h5M5.5 7v2.5M18.5 7v2.5M12 15v5M9.5 17.5h5" />
    </svg>
  );
}

export function BoltIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2" />
    </svg>
  );
}


