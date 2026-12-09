// Load .env before anything reads process.env. Every module that needs
// configuration imports `env` from here, so load order is guaranteed.
import "dotenv/config";

import { randomBytes } from "crypto";
import type { SignOptions } from "jsonwebtoken";

const onRender = Boolean(process.env.RENDER);
const isProduction = process.env.NODE_ENV === "production" || onRender;

function fail(message: string): never {
    console.error(`\n[config] ${message}\n[config] See backend/.env.example for every setting.\n`);
    process.exit(1);
}

function resolveJwtSecret(): string {
    const value = process.env.JWT_SECRET ?? "";
    if (value !== "") return value;
    if (isProduction) fail("JWT_SECRET is not set. Refusing to start: sessions can't be signed securely.");
    // Local development only: boot anyway with a throwaway secret.
    console.warn(
        "[config] JWT_SECRET is not set. Using a temporary random secret for this run, so you'll be signed out on every restart. Add JWT_SECRET to backend/.env to keep sessions.",
    );
    return randomBytes(48).toString("base64");
}

if ((process.env.DATABASE_URL ?? "") === "") {
    if (isProduction) fail("DATABASE_URL is not set.");
    console.warn("[config] DATABASE_URL is not set. Any request that touches the database will fail. Add it to backend/.env.");
}

const jwtSecret = resolveJwtSecret();
if (jwtSecret.length < 32) {
    console.warn("[security] JWT_SECRET is shorter than 32 characters. Generate a long random value, for example: openssl rand -base64 48");
}

// Number of reverse proxies in front of the app (Render, Railway, etc. use 1), or any value Express accepts.
const trustProxyRaw = process.env.TRUST_PROXY ?? "1";

const turnstileSecret = process.env.TURNSTILE_SECRET_KEY || "";
if (isProduction && !turnstileSecret) {
    console.warn("[security] TURNSTILE_SECRET_KEY is not set, so signup and sign-in have no bot check.");
}

export const env = {
    port: Number(process.env.PORT ?? 8787),
    jwtSecret,
    jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? "7d") as NonNullable<SignOptions["expiresIn"]>,
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    // Cloudflare Turnstile secret for the signup and sign-in bot check. Empty turns the check off.
    turnstileSecret,
    corsOrigins: process.env.CORS_ORIGINS
        ? process.env.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
        : [
              "https://blognest-project.vercel.app",
              "https://blognest.bylakshayjain.online",
              // Local dev sites are only trusted when running locally. Any port, because Vite
              // moves to 5174, 5175... when 5173 is taken by another project.
              ...(isProduction ? [] : [/^http:\/\/localhost:\d+$/]),
          ],
    // The session cookie. In production the "__Host-" prefix makes browsers refuse it unless it
    // is Secure, has no Domain and covers the whole host, so other subdomains of the site can
    // never set or read it. Local dev runs on plain http, which can't hold a Secure cookie.
    sessionCookie: isProduction ? "__Host-session" : "session",
    secureCookies: isProduction,
    trustProxy: /^\d+$/.test(trustProxyRaw) ? Number(trustProxyRaw) : trustProxyRaw,
    // Header with the visitor's real IP, for rate limits, set by a proxy that replaces any
    // value the visitor sends. Every request to Render passes through Cloudflare, which sets
    // CF-Connecting-IP. Render's own X-Forwarded-For can't be used: the hop next to the app
    // is a Render proxy shared by every visitor. Leave it empty anywhere a visitor could reach
    // the server without such a proxy, or they could pick their own IP.
    clientIpHeader: (process.env.CLIENT_IP_HEADER ?? (onRender ? "cf-connecting-ip" : "")).trim().toLowerCase(),
};
