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
    }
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
 * The user id in this request's session cookie, or null. Only the httpOnly cookie is accepted,
 * never a header, so page scripts never hold the token. Tokens without an expiry are refused.
 */
function readSession(req: Request<unknown>): string | null {
    const token = readCookie(req, env.sessionCookie);
    if (token === undefined) return null;
    try {
        const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"], maxAge: env.jwtExpiresIn });
        return typeof payload === "object" && typeof payload.id === "string" && typeof payload.exp === "number"
            ? payload.id
            : null;
    } catch {
        return null;
    }
}

const cookieOptions = () => ({ httpOnly: true, secure: env.secureCookies, sameSite: "lax" as const, path: "/" });

/** Sign a user in: a new token in the httpOnly cookie, which expires exactly when the token does. */
export function startSession(res: Response, userId: string) {
    const token = signToken(userId);
    const { exp } = jwt.decode(token) as { exp: number };
    res.cookie(env.sessionCookie, token, { ...cookieOptions(), expires: new Date(exp * 1000) });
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
        const id = readSession(req);
        if (id === null) throw new HttpError(401, "Please sign in to continue.");
        const user = await prisma.user.findUnique({ where: { id }, select: { role: true, suspendedAt: true } });
        if (!user) throw new HttpError(401, "Your session has expired. Please sign in again.");
        // A 401 signs the browser out, so a suspended account loses open sessions too.
        if (user.suspendedAt) throw new HttpError(401, SUSPENDED_MESSAGE, "account_suspended");
        if (role !== undefined && user.role !== role) throw new HttpError(403, "You don't have permission to do that.");
        res.locals.userId = id;
        next();
    };
}

/** Note who is signing in when a valid session is sent, without requiring one. */
export function optionalAuth<P>(req: Request<P>, res: Response, next: NextFunction) {
    res.locals.userId = readSession(req) ?? undefined;
    next();
}

/** The signed-in user's id, for routes behind requireAuth. */
export function currentUserId(res: Response): string {
    const id = res.locals.userId;
    if (id === undefined) throw new HttpError(401, "Please sign in to continue.");
    return id;
}
