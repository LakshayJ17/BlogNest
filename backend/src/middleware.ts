import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { env } from "./env";
import { prisma } from "./lib/prisma";
import { HttpError } from "./lib/errors";

declare module "express-serve-static-core" {
    interface Locals {
        /** Set by requireAuth, or by optionalAuth when a valid session is sent. */
        userId?: string;
        /** The session that signed this request in, so /me can move a Bearer session into a cookie. */
        session?: Session;
    }
}

interface Session {
    userId: string;
    token: string;
    expiresAt: Date;
    via: "cookie" | "bearer";
}

export const SUSPENDED_MESSAGE = "This account has been suspended.";

export function signToken(userId: string): string {
    return jwt.sign({ id: userId }, env.jwtSecret, { algorithm: "HS256", expiresIn: env.jwtExpiresIn });
}

/** One cookie from the Cookie header, or undefined. */
function readCookie(req: Request<unknown>, name: string): string | undefined {
    for (const part of (req.headers.cookie ?? "").split(";")) {
        const at = part.indexOf("=");
        if (at === -1 || part.slice(0, at).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(at + 1).trim());
        } catch {
            return undefined; // A malformed value is treated as no cookie.
        }
    }
    return undefined;
}

/**
 * The session in this request, or null. The httpOnly cookie is the normal way in. A Bearer
 * header is still accepted while browsers that signed in before the cookie switch move over
 * (GET /me converts them); it can be removed once those 7-day tokens have expired.
 * Tokens without an expiry (from the old backend) are refused.
 */
function readSession(req: Request<unknown>): Session | null {
    const cookie = readCookie(req, env.sessionCookie);
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const token = cookie ?? bearer;
    if (token === undefined) return null;
    try {
        const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"], maxAge: env.jwtExpiresIn });
        if (typeof payload !== "object" || typeof payload.id !== "string" || typeof payload.exp !== "number") return null;
        return { userId: payload.id, token, expiresAt: new Date(payload.exp * 1000), via: cookie === undefined ? "bearer" : "cookie" };
    } catch {
        return null;
    }
}

const cookieOptions = () => ({ httpOnly: true, secure: env.secureCookies, sameSite: "lax" as const, path: "/" });

/** Store a session in the httpOnly cookie. It expires exactly when the token inside does. */
export function setSessionCookie(res: Response, token: string, expiresAt: Date) {
    res.cookie(env.sessionCookie, token, { ...cookieOptions(), expires: expiresAt });
}

/** Sign a user in: a new token, stored in the cookie. */
export function startSession(res: Response, userId: string) {
    const token = signToken(userId);
    const payload = jwt.decode(token) as { exp: number };
    setSessionCookie(res, token, new Date(payload.exp * 1000));
    return token;
}

export function endSession(res: Response) {
    res.clearCookie(env.sessionCookie, cookieOptions());
}

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const allowedOrigin = (origin: string) => env.corsOrigins.some((o) => (typeof o === "string" ? o === origin : o.test(origin)));

/**
 * CSRF defence. Browsers attach the session cookie to every request, including ones another
 * site starts, so a write must come from one of our own exact origins. Browsers always send
 * Origin on these requests, so a write that carries the cookie but no Origin is refused too.
 * SameSite=Lax and the JSON content type (which forces a CORS preflight) already stop this;
 * this is the layer that doesn't depend on browser behaviour.
 */
export function sameOriginWrites(req: Request, _res: Response, next: NextFunction) {
    if (!UNSAFE.has(req.method)) {
        next();
        return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined ? !allowedOrigin(origin) : readCookie(req, env.sessionCookie) !== undefined) {
        throw new HttpError(403, "This request didn't come from BlogNest, so it was refused.");
    }
    next();
}

/**
 * Require a signed-in user, optionally with a role. The user is re-read on every
 * request, so deletions, role changes and suspensions apply at once.
 */
export function requireAuth(role?: Role) {
    return async <P>(req: Request<P>, res: Response, next: NextFunction) => {
        const session = readSession(req);
        if (session === null) throw new HttpError(401, "Please sign in to continue.");
        const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { role: true, suspendedAt: true } });
        if (!user) throw new HttpError(401, "Your session has expired. Please sign in again.");
        // A 401 signs the browser out, so a suspended account loses open sessions too.
        if (user.suspendedAt) throw new HttpError(401, SUSPENDED_MESSAGE, "account_suspended");
        if (role !== undefined && user.role !== role) throw new HttpError(403, "You don't have permission to do that.");
        res.locals.userId = session.userId;
        res.locals.session = session;
        next();
    };
}

/** Note who is signing in when a valid session is sent, without requiring one. */
export function optionalAuth<P>(req: Request<P>, res: Response, next: NextFunction) {
    res.locals.userId = readSession(req)?.userId;
    next();
}

/** The signed-in user's id, for routes behind requireAuth. */
export function currentUserId(res: Response): string {
    const id = res.locals.userId;
    if (id === undefined) throw new HttpError(401, "Please sign in to continue.");
    return id;
}
