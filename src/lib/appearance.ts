/**
 * Puts the appearance settings on <html> as data attributes; the theme
 * stylesheet (styles/theme.ts) turns those into colours. The boot script runs
 * the same step inline in <head>, before first paint, so a light-theme user
 * never sees a dark flash while React loads.
 */
import {
  DIRECTIONS,
  SETTINGS_STORAGE_KEY,
  THEMES,
  type DirectionSetting,
  type ThemeSetting,
} from "./settings-store";

export const DEFAULT_THEME_ATTRIBUTES = {
  "data-theme": "system",
  "data-direction": "green-red",
} as const;

export function applyAppearance(
  root: HTMLElement,
  appearance: { theme: ThemeSetting; direction: DirectionSetting },
): void {
  root.dataset.theme = appearance.theme;
  root.dataset.direction = appearance.direction;
}

/**
 * Inline <head> script. Built from the same constants as the settings store,
 * so the allowed values can't drift; anything unexpected keeps the defaults.
 */
export const appearanceBootScript = `(function(){try{
var s=JSON.parse(localStorage.getItem(${JSON.stringify(SETTINGS_STORAGE_KEY)})||"{}"),d=document.documentElement;
if(${JSON.stringify(THEMES)}.indexOf(s.theme)>=0)d.dataset.theme=s.theme;
if(${JSON.stringify(DIRECTIONS)}.indexOf(s.direction)>=0)d.dataset.direction=s.direction;
}catch(e){}})();`;
