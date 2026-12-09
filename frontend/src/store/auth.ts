import { create } from "zustand";
import { toast } from "react-toastify";
import { api, isStatus, onUnauthorized } from "../lib/api";
import { clearLegacyToken, hasSessionHint, setSessionHint } from "../lib/session";
import type { User } from "../lib/types";

interface AuthState {
  /**
   * Whether this browser probably has a session. The session itself is an httpOnly cookie
   * that JavaScript can't read; `user` being set is what proves it is valid.
   */
  signedIn: boolean;
  user: User | null;
  /** True while the signed-in user's profile is loading. */
  isLoading: boolean;
  /** Call after the API has set the session cookie (sign-in, sign-up, Google). */
  markSignedIn: () => void;
  logout: () => void;
  fetchUserData: () => Promise<void>;
  setLiked: (postId: string, liked: boolean) => void;
}

const initialSignedIn = hasSessionHint();

export const useAuthStore = create<AuthState>((set, get) => ({
  signedIn: initialSignedIn,
  user: null,
  // Start in the loading state when a session probably exists, so guarded routes
  // don't redirect before we know who the user is.
  isLoading: initialSignedIn,

  markSignedIn: () => {
    setSessionHint(true);
    set({ signedIn: true });
  },

  logout: () => {
    // Only the server can clear an httpOnly cookie. Sign out here at once either way.
    void api.post("/user/logout").catch(() => undefined);
    clearLegacyToken();
    setSessionHint(false);
    set({ signedIn: false, user: null, isLoading: false });
  },

  fetchUserData: async () => {
    if (!get().signedIn) {
      set({ isLoading: false });
      return;
    }

    set({ isLoading: true });
    try {
      const { data } = await api.get<User>("/user/me");
      // The session is in the cookie now (GET /me moves an old token there), so drop the old copy
      // and keep the hint, so the next page load knows to ask for the profile.
      clearLegacyToken();
      setSessionHint(true);
      set({ user: data });
    } catch (error) {
      if (isStatus(error, 401) || isStatus(error, 403) || isStatus(error, 404)) {
        get().logout();
      } else {
        // Network trouble: keep the token so a reload can recover.
        toast.error("Couldn't load your account. Check your connection and refresh.", {
          toastId: "me-failed",
        });
      }
    } finally {
      set({ isLoading: false });
    }
  },

  setLiked: (postId, liked) => {
    const user = get().user;
    if (!user) return;
    const ids = new Set(user.likedPostIds);
    if (liked) ids.add(postId);
    else ids.delete(postId);
    set({ user: { ...user, likedPostIds: [...ids] } });
  },
}));

onUnauthorized((reason) => {
  const { signedIn, logout } = useAuthStore.getState();
  if (!signedIn) return;
  logout();
  if (reason === "suspended") {
    toast.error("This account has been suspended.", { toastId: "account-suspended" });
  } else {
    toast.info("Your session has expired. Please sign in again.", { toastId: "session-expired" });
  }
});
