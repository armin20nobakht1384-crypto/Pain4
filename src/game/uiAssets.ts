export interface UiAssets {
  titleBanner: string | null;
  survivorCard: string | null;
  monsterCard: string | null;
  matchmakingBg: string | null;
  loaded: boolean;
}

const NULL_UI_ASSETS: UiAssets = {
  titleBanner: null,
  survivorCard: null,
  monsterCard: null,
  matchmakingBg: null,
  loaded: false,
};

export function useUiAssets(): UiAssets {
  return NULL_UI_ASSETS;
}
