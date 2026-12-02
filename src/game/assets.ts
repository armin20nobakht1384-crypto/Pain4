export type SpriteSheetKey = 'survivor' | 'monster' | 'props';

export interface MonsterAnims {
  idle: HTMLCanvasElement[]; walk: HTMLCanvasElement[]; walkBack: HTMLCanvasElement[];
  attack: HTMLCanvasElement[]; roar: HTMLCanvasElement[]; crouch: HTMLCanvasElement[];
}
export interface SurvivorAnims { frontWalk: HTMLCanvasElement[]; backWalk: HTMLCanvasElement[]; }

export const ASSET_MANIFEST = {
  baseDir: '/assets',
  extensions: ['.webp', '.png', '.jpg'] as const,
  mapName: 'map',
  sheets: ['survivor', 'monster', 'props'] as readonly SpriteSheetKey[],
} as const;

export class AssetManager {
  version = 0;
  map: HTMLCanvasElement | HTMLImageElement | null = null;
  sheets: Record<SpriteSheetKey, Array<HTMLCanvasElement | null> | null> = { survivor: null, monster: null, props: null };
  monsterAnims: MonsterAnims = { idle: [], walk: [], walkBack: [], attack: [], roar: [], crouch: [] };
  survivorAnims: SurvivorAnims = { frontWalk: [], backWalk: [] };
  woodsGround: HTMLCanvasElement | HTMLImageElement | null = null;
  trees: Array<HTMLCanvasElement | null> | null = null;
  woodsRocks: Array<HTMLCanvasElement | null> | null = null;
  woodsFoliage: Array<HTMLCanvasElement | null> | null = null;
  woodsLoot: Array<HTMLCanvasElement | null> | null = null;

  constructor(_autoLoad = true) {}
  hasMonsterAnims(): boolean { return false; }
  hasSurvivorAnims(): boolean { return false; }
  loadAll(): void {}
}
