// The theme a new install starts with follows the system's light or dark setting. An install that already stored
// anything keeps what it had (the dark default), so an update never changes how an existing user's ArkMD looks.
export const DARK_DEFAULT = "one-dark-pro";   // the most widely installed editor theme
export const LIGHT_DEFAULT = "github-light";

/** True when nothing of ArkMD's is stored yet (every stored key starts with "ark."). */
export function isFreshInstall(storage) {
  try {
    for (let i = 0; i < storage.length; i++) if (String(storage.key(i)).startsWith("ark.")) return false;
    return true;
  } catch { return false; }     // storage unavailable: keep the dark default
}

/** The theme a new install starts with, for a system that prefers dark or light. */
export const firstRunTheme = (prefersDark) => (prefersDark ? DARK_DEFAULT : LIGHT_DEFAULT);
