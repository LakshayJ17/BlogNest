// localStorage can throw (private mode, blocked storage), so every access is guarded.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the hint is lost, the session cookie still works.
  }
}

const LEGACY_TOKEN_KEY = "token";
const SIGNED_IN_KEY = "signed-in";

/**
 * A token saved before sessions moved to an httpOnly cookie. It is sent once, so GET /me can
 * move it into the cookie, and then deleted. Remove this once those 7-day tokens have expired.
 */
export const readLegacyToken = () => read(LEGACY_TOKEN_KEY);
export const clearLegacyToken = () => {
  write(LEGACY_TOKEN_KEY, null);
};

/**
 * Not the session itself (that is an httpOnly cookie JavaScript can't read), just a hint that
 * one probably exists. Guests have no hint, so they never wait for GET /me on page load.
 */
export const hasSessionHint = () => read(SIGNED_IN_KEY) === "1" || readLegacyToken() !== null;
export const setSessionHint = (on: boolean) => {
  write(SIGNED_IN_KEY, on ? "1" : null);
};

/**
 * Only allow paths on this site, so ?next= can't redirect off-site.
 * Resolve with the URL parser instead of string checks: browsers strip tabs and
 * newlines and treat "\" as "/", so "/\t/evil.com" would become "//evil.com".
 */
export function safeRedirectPath(path: string | null | undefined): string | null {
  if (!path || !path.startsWith("/")) return null;
  try {
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
