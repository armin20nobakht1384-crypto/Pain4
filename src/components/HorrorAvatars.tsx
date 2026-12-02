import React from 'react';
import type { AvatarId } from '../services/accountStorage';

export interface HorrorAvatarMeta {
  id: AvatarId;
  label: string;
}

export const HORROR_AVATARS: readonly HorrorAvatarMeta[] = [
  { id: 'plague-mask', label: 'Plague Mask' },
  { id: 'lantern-scout', label: 'Lantern Scout' },
  { id: 'cursed-skull', label: 'Cursed Skull' },
  { id: 'night-stalker', label: 'Night Stalker' },
  { id: 'iron-warden', label: 'Iron Warden' },
  { id: 'blood-hood', label: 'Blood Hood' },
] as const;

interface HorrorAvatarProps {
  avatarId: AvatarId;
  className?: string;
}

export function HorrorAvatar({ avatarId, className = 'w-12 h-12' }: HorrorAvatarProps) {
  switch (avatarId) {
    case 'plague-mask':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Plague Mask">
          <defs>
            <radialGradient id="avPlagueBg" cx="50%" cy="38%" r="65%">
              <stop offset="0%" stopColor="#351115" />
              <stop offset="100%" stopColor="#090a0f" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avPlagueBg)" />
          {/* Wide-brimmed dark hat */}
          <path d="M10 25 C20 19, 44 19, 54 25 L48 27 C40 23, 24 23, 16 27 Z" fill="#17161c" stroke="#524943" strokeWidth="1.2" />
          <path d="M20 22 L24 11 C28 9, 36 9, 40 11 L44 22 Z" fill="#111016" stroke="#443d38" strokeWidth="1.2" />
          {/* Hood / shoulders */}
          <path d="M12 64 C14 48, 22 44, 32 44 C42 44, 50 48, 52 64 Z" fill="#141319" stroke="#3f1d21" strokeWidth="1.2" />
          {/* Leather plague mask + curved beak */}
          <path d="M21 26 C21 22, 43 22, 43 26 L44 38 C42 44, 38 47, 32 54 C26 47, 22 44, 20 38 Z" fill="#d8cbb8" stroke="#2c2420" strokeWidth="1.5" />
          <path d="M32 34 L36 46 L32 54 L28 46 Z" fill="#bfb09a" stroke="#45372f" strokeWidth="1" />
          {/* Crimson glass goggles */}
          <circle cx="26.5" cy="33" r="4.3" fill="#180a0c" stroke="#6b5c50" strokeWidth="1.4" />
          <circle cx="37.5" cy="33" r="4.3" fill="#180a0c" stroke="#6b5c50" strokeWidth="1.4" />
          <circle cx="26.5" cy="33" r="2.2" fill="#dc2626" />
          <circle cx="37.5" cy="33" r="2.2" fill="#dc2626" />
          <circle cx="25.6" cy="32" r="0.8" fill="#fecaca" />
          <circle cx="36.6" cy="32" r="0.8" fill="#fecaca" />
          {/* Stitches */}
          <path d="M32 38 V50" stroke="#52433a" strokeWidth="1" strokeDasharray="2 2" />
        </svg>
      );

    case 'lantern-scout':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Lantern Scout">
          <defs>
            <radialGradient id="avLanternBg" cx="68%" cy="62%" r="65%">
              <stop offset="0%" stopColor="#5c3513" />
              <stop offset="55%" stopColor="#1e1312" />
              <stop offset="100%" stopColor="#08090d" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avLanternBg)" />
          {/* Hooded cloak */}
          <path d="M9 64 C11 47, 17 41, 29 41 C41 41, 46 47, 48 64 Z" fill="#181920" stroke="#4b3f35" strokeWidth="1.2" />
          <path d="M16 42 C14 25, 20 13, 30 13 C40 13, 45 24, 43 42 C38 36, 22 36, 16 42 Z" fill="#1e2028" stroke="#635344" strokeWidth="1.3" />
          {/* Shadowed face + amber eyes */}
          <ellipse cx="29.5" cy="29" rx="8.5" ry="10" fill="#0b0b10" />
          <path d="M24.5 28.5 L27.8 29.3 L24.8 30.2 Z" fill="#f59e0b" />
          <path d="M34.5 28.5 L31.2 29.3 L34.2 30.2 Z" fill="#f59e0b" />
          {/* Scarf */}
          <path d="M20 39 Q29.5 44 39 39 L40 46 Q29.5 50 19 46 Z" fill="#7f1d1d" stroke="#3b0d0d" strokeWidth="1.1" />
          {/* Hanging brass lantern */}
          <path d="M49 27 V34" stroke="#a88c66" strokeWidth="1.4" />
          <rect x="44" y="34" width="10" height="14" rx="2" fill="#1f1a17" stroke="#b59461" strokeWidth="1.3" />
          <rect x="46" y="36.5" width="6" height="9" rx="1" fill="#fbbf24" />
          <circle cx="49" cy="41" r="2.2" fill="#fffbeb" />
          <path d="M43 34 H55 M43 48 H55" stroke="#b59461" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case 'cursed-skull':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Cursed Skull">
          <defs>
            <radialGradient id="avSkullBg" cx="50%" cy="42%" r="60%">
              <stop offset="0%" stopColor="#450a0a" />
              <stop offset="100%" stopColor="#08080c" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avSkullBg)" />
          {/* Ritual halo ring */}
          <circle cx="32" cy="31" r="23" fill="none" stroke="#991b1b" strokeWidth="1.2" strokeDasharray="4 3" opacity="0.7" />
          {/* Cranium */}
          <path d="M17 31 C17 18, 24 12, 32 12 C40 12, 47 18, 47 31 C47 37, 44 41, 41 43 V50 C41 52, 38 53, 32 53 C26 53, 23 52, 23 50 V43 C20 41, 17 37, 17 31 Z" fill="#e5dccb" stroke="#2c2420" strokeWidth="1.6" />
          {/* Forehead fracture */}
          <path d="M36 14 L33 20 L35 24" fill="none" stroke="#574a40" strokeWidth="1.3" strokeLinecap="round" />
          {/* Hollow sockets with blood-ember pupils */}
          <path d="M21 31 C21 27, 28 27, 29 31 C28 36, 22 36, 21 31 Z" fill="#0d090b" />
          <path d="M35 31 C36 27, 43 27, 43 31 C42 36, 36 36, 35 31 Z" fill="#0d090b" />
          <circle cx="25.2" cy="31.3" r="2" fill="#ef4444" />
          <circle cx="38.8" cy="31.3" r="2" fill="#ef4444" />
          {/* Nasal cavity */}
          <path d="M32 35 L29.5 40.5 H34.5 Z" fill="#181214" />
          {/* Teeth lines */}
          <path d="M25 46 H39 M27 44 V51 M30.3 44 V51 M33.7 44 V51 M37 44 V51" stroke="#3c322c" strokeWidth="1.3" />
        </svg>
      );

    case 'night-stalker':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Night Stalker">
          <defs>
            <radialGradient id="avStalkerBg" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#2b1224" />
              <stop offset="100%" stopColor="#07080d" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avStalkerBg)" />
          {/* Jagged silhouette horns / collar */}
          <path d="M10 64 L16 42 L24 46 L32 43 L40 46 L48 42 L54 64 Z" fill="#121118" stroke="#5b1e29" strokeWidth="1.3" />
          <path d="M18 32 L13 13 L24 22 C28 19, 36 19, 40 22 L51 13 L46 32 C46 42, 40 49, 32 51 C24 49, 18 42, 18 32 Z" fill="#181620" stroke="#7f1d1d" strokeWidth="1.4" />
          {/* Glowing predator eyes */}
          <path d="M22 31 L29 33.5 L23 35.5 Z" fill="#ff2a55" />
          <path d="M42 31 L35 33.5 L41 35.5 Z" fill="#ff2a55" />
          {/* Pale scar slashes */}
          <path d="M21 24 L27 39 M25 23 L30 37" stroke="#e5dccb" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
          {/* Grim grin */}
          <path d="M24 42 Q32 46 40 42" fill="none" stroke="#991b1b" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M26 43 L27 45 M30 44 L30.5 46.5 M34 44 L33.5 46.5 M38 43 L37 45" stroke="#e7e0d2" strokeWidth="1.1" />
        </svg>
      );

    case 'iron-warden':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Iron Warden">
          <defs>
            <radialGradient id="avWardenBg" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#262830" />
              <stop offset="100%" stopColor="#090a0f" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avWardenBg)" />
          {/* Armored shoulders */}
          <path d="M10 64 L16 47 L32 44 L48 47 L54 64 Z" fill="#1b1d24" stroke="#52525b" strokeWidth="1.3" />
          {/* Iron grate helmet */}
          <path d="M19 22 C19 14, 25 11, 32 11 C39 11, 45 14, 45 22 V41 C45 47, 39 51, 32 52 C25 51, 19 47, 19 41 Z" fill="#2c2e38" stroke="#71717a" strokeWidth="1.5" />
          {/* Vertical iron bars */}
          <rect x="23" y="26" width="18" height="10" rx="2" fill="#0b0b0f" stroke="#52525b" strokeWidth="1" />
          <circle cx="28" cy="31" r="1.8" fill="#dc2626" />
          <circle cx="36" cy="31" r="1.8" fill="#dc2626" />
          <path d="M26 26 V36 M32 26 V36 M38 26 V36" stroke="#71717a" strokeWidth="1.6" />
          {/* Rivets & central ridge */}
          <path d="M32 11 V26 M32 36 V52" stroke="#9ca3af" strokeWidth="1.2" opacity="0.6" />
          <circle cx="22.5" cy="21" r="1.1" fill="#a1a1aa" />
          <circle cx="41.5" cy="21" r="1.1" fill="#a1a1aa" />
          <circle cx="22.5" cy="42" r="1.1" fill="#a1a1aa" />
          <circle cx="41.5" cy="42" r="1.1" fill="#a1a1aa" />
        </svg>
      );

    case 'blood-hood':
      return (
        <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Blood Hood">
          <defs>
            <radialGradient id="avBloodBg" cx="50%" cy="40%" r="65%">
              <stop offset="0%" stopColor="#4c0d14" />
              <stop offset="100%" stopColor="#08080c" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="10" fill="url(#avBloodBg)" />
          {/* Crimson ritual hood */}
          <path d="M10 64 C12 45, 18 39, 32 39 C46 39, 52 45, 54 64 Z" fill="#5c1118" stroke="#991b1b" strokeWidth="1.3" />
          <path d="M15 44 C13 24, 21 10, 32 9 C43 10, 51 24, 49 44 C43 38, 21 38, 15 44 Z" fill="#7f1d1d" stroke="#b91c1c" strokeWidth="1.4" />
          {/* Bone porcelain half-mask inside hood */}
          <ellipse cx="32" cy="31" rx="10.5" ry="12.5" fill="#09090d" />
          <path d="M23 26 C24 21, 40 21, 41 26 L40 37 C37 41, 27 41, 24 37 Z" fill="#e7e0d2" stroke="#3f1d21" strokeWidth="1.2" />
          {/* Weeping crimson eye slits */}
          <path d="M25.5 29.5 L29.8 30.5 L26 31.8 Z" fill="#09090d" />
          <path d="M38.5 29.5 L34.2 30.5 L38 31.8 Z" fill="#09090d" />
          <path d="M27.5 32.2 V38.5 M36.5 32.2 V37.2" stroke="#b91c1c" strokeWidth="1.4" strokeLinecap="round" />
          {/* Sigil on forehead */}
          <path d="M32 23.5 V27.5 M30.2 25.5 H33.8" stroke="#991b1b" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
  }
}
