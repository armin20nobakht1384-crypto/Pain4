# بایبل طراحی بازی — سیستم پیشرفت، کریستال خون و بازار هیولا (`06-monster-market-and-system`)

این سند پیشرفت خارج از مسابقه (`Nightmare XP`)، محدودیت اسلات‌ها و بونوس نایابی منو، قوانین درفت ۲ کارتی، مصرف کریستال خون و بازار سیاه هیولا را مستند می‌کند.

---

## ۱. پیشرفت `Nightmare XP` و سقف اسلات‌های منو (`monsterProgression.ts`)

سطح هیولای حساب از `Lv.1` تا `Lv.10` (`MONSTER_MAX_MENU_LEVEL = 10`) با تجمیع `monsterNightmareXp` بالا می‌رود. **سقف اسلات مهارت در منو قفل می‌شود و وسط مسابقه هرگز افزایش نمی‌یابد:**

| سطح هیولا (`Level`) | آستانهٔ XP (`MONSTER_LEVEL_XP_THRESHOLDS`) | لقب (`Title`) | سقف اسلات (`skillSlots`) | بونوس نایابی (`rarityBonusPct`) |
| :--- | :--- | :--- | :--- | :--- |
| `Lv.1` / `Lv.2` | `0` / `150` | `Feral Stalker` | **`2` اسلات** | `+0%` |
| `Lv.3` / `Lv.4` / `Lv.5` | `350` / `600` / `950` | `Bloodfiend` | **`3` اسلات** | `+15%` |
| `Lv.6` / `Lv.7` / `Lv.8` | `1400` / `1950` / `2650` | `Dread Warden` | **`4` اسلات** | `+30%` |
| `Lv.9` / `Lv.10` | `3500` / `4600` | `Lord of Night` | **`5` اسلات** | `+45%` |

### فرمول کسب Nightmare XP در پایان مسابقه (`calculateMonsterMatchNightmareXp`)
- **فرمول:** `45` (پایهٔ حضور) + `95` (اگر پیروز شود) + `(28 × survivorsKilled)` + `(12 × doorsBreached)`.
- *نکتهٔ پیشرفت حساب:* علاوه بر جدول `Lv.1..10` هیولا، سیستم سطح عمومی حساب در `accountStorage.ts` نیز برای `nightmareXp` از فرمول `Math.round(140 * Math.pow(level, 1.25))` استفاده می‌کند و اسکین‌های عطفی (`Lv 3, 6, 10, 15, 22, 32`) را باز می‌کند.

---

## ۲. درفت ۲ کارتی داخل مسابقه (`In-Match Level-Up 2-Card Draft`)

در سطوح **`2`، `4`، `6` و `8`** داخل مسابقه، دقیقاً **۲ مهارت تصادفی نداشته‌شده** به بازیکن پیشنهاد می‌شود (با قابلیت رد کردن `Skip` یا جایگزینی `Replace` وقتی تمام اسلات‌های منو پر هستند):

| سطح داخل مچ | ردهٔ پایهٔ درفت (`Base Tier`) | شانس ارتقای رده با بونوس منو (`rarityBonusPct`) |
| :--- | :--- | :--- |
| `Lv.2` | `Common` | تبدیل به `Rare`: `5% + rarityBonusPct` (`BASE_COMMON_TO_RARE_UPGRADE = 5`) |
| `Lv.4` | `Rare` | تبدیل به `Legendary`: `10% + (0.5 × rarityBonusPct)` (`BASE_RARE_TO_LEGENDARY_UPGRADE = 10`) |
| `Lv.6` | `Rare` | **۲ برابر شانس ارتقا به `Legendary`:** `2 × (10% + 0.5 × rarityBonusPct)` |
| `Lv.8` | `Legendary` | تضمینی `Legendary` |

---

## ۳. قوانین کریستال خون (`Blood Crystals`) در مسابقه

کریستال‌های خون از کشتن اهریمن‌های منطقهٔ جهنم (`55%` پایه، `70%` با `infernal_feast`) به دست می‌آیند و ۲ کاربرد فوری در HUD هیولا (`MonsterMatchHUD.tsx`) دارند:

- **درمان اضطراری (`Heal`):**
  - هزینه: **`1 Blood Crystal`** (`CRYSTAL_HEAL_COST = 1`).
  - اثر: بازیابی **`30% max HP`** (`CRYSTAL_HEAL_PCT = 0.30`) با کول‌داون **`8` ثانیه** (`CRYSTAL_HEAL_COOLDOWN_SEC = 8.0`).
- **خرید مستقیم مهارت بر اساس رده (`Direct Tier Buy`):**
  - `Common`: **`1` کریستال** | `Rare`: **`2` کریستال** | `Legendary`: **`4` کریستال** (`CRYSTAL_TIER_COSTS`).
  - از همان قانون سقف اسلات (`2–5`) و پنجرهٔ جایگزینی (`Replace`) یا رد کردن پیروی می‌کند.

---

## ۴. بازار سیاه هیولا و اسکین‌ها (`MONSTER_BLACK_MARKET_CATALOG` و `MONSTER_SKINS`)

تمامی آیتم‌های بازار سیاه هیولا در منو با **زمرد (`Emeralds`)** خریداری می‌شوند:

| شناسه (`id`) | دسته‌بندی (`category`) | قیمت (`emeraldCost`) | پاداش دقیق |
| :--- | :--- | :--- | :--- |
| `xp_ember_essence` | `nightmare_xp` | `2 Emeralds` | `+120 Nightmare XP` |
| `xp_blood_chalice` | `nightmare_xp` | `5 Emeralds` | `+350 Nightmare XP` |
| `xp_abyssal_heart` | `nightmare_xp` | `10 Emeralds` | `+800 Nightmare XP` |
| `keys_single` | `blood_keys` | `3 Emeralds` | `+1 Blood Key` |
| `keys_bundle` | `blood_keys` | `12 Emeralds` | `+5 Blood Keys` |

### اسکین‌های هیولا (`MONSTER_SKINS`)

| شناسه (`id`) | نام و نایابی (`rarity`) | قیمت (`emeraldCost`) | رنگ اصلی و جلوه |
| :--- | :--- | :--- | :--- |
| `crimson_stalker` | `Crimson Stalker` (`Common`) | `0` (پیش‌فرض باز) | `#dc2626` / `#fb7185` |
| `obsidian_reaper` | `Obsidian Reaper` (`Rare`) | `6 Emeralds` | `#7c3aed` / `#c084fc` |
| `ashen_wraith` | `Ashen Wraith` (`Epic`) | `12 Emeralds` | `#0f766e` / `#5eead4` |
| `abyssal_overlord` | `Abyssal Overlord` (`Legendary`) | `20 Emeralds` | `#be123c` / `#fbbf24` |
