import axios from "axios";
import { BACKEND_URL } from "../config";
import { hasSessionHint, readLegacyToken } from "./session";

export const API_BASE = `${BACKEND_URL}/api/v1`;

export const api = axios.create({
  baseURL: API_BASE,
  // The backend host can take a while to wake up.
  timeout: 60_000,
  // Send the httpOnly session cookie. The API is on a subdomain of this site, so it counts as same-site.
  withCredentials: true,
});

/** Headers for a browser still holding a pre-cookie token, until GET /me moves it into the cookie. */
export function legacyAuthHeader(): Record<string, string> {
  const token = readLegacyToken();
  return token === null ? {} : { Authorization: `Bearer ${token}` };
}

api.interceptors.request.use((config) => {
  Object.assign(config.headers, legacyAuthHeader());
  return config;
});

export type SignOutReason = "expired" | "suspended";

let unauthorizedHandler: ((reason: SignOutReason) => void) | null = null;

/** Called when the API rejects the session (expired, revoked, or the account was suspended). */
export function onUnauthorized(handler: (reason: SignOutReason) => void) {
  unauthorizedHandler = handler;
}

/** The JSON error body every API failure sends. */
type ErrorBody = { error?: unknown; code?: unknown } | undefined;

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError<ErrorBody>(error) && error.response?.status === 401 && hasSessionHint()) {
      unauthorizedHandler?.(error.response.data?.code === "account_suspended" ? "suspended" : "expired");
    }
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  },
);

export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (axios.isAxiosError<ErrorBody>(error)) {
    const message = error.response?.data?.error;
    if (typeof message === "string" && message) return message;
    if (error.code === "ECONNABORTED") return "The server took too long to respond. Please try again.";
    if (!error.response) return "Can't reach the server. Check your connection and try again.";
  }
  return fallback;
}

export function isStatus(error: unknown, status: number): boolean {
  return axios.isAxiosError(error) && error.response?.status === status;
}
