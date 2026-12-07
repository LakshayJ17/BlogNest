import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { env } from "./env";
import { prisma } from "./lib/prisma";
import { HttpError } from "./lib/errors";

declare module "express-serve-static-core" {
    interface Locals {
        /** Set by requireAuth, or by optionalAuth when a valid token is sent. */
        userId?: string;
    }
}

export const SUSPENDED_MESSAGE = "This account has been suspended.";

export function signToken(userId: string): string {
    return jwt.sign({ id: userId }, env.jwtSecret, { algorithm: "HS256", expiresIn: env.jwtExpiresIn });
}

/** The user id in a valid Bearer token, or null. Tokens without an expiry (from the old backend) are refused. */
function tokenUserId(req: Request<unknown>): string | null {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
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

/**
 * Require a signed-in user, optionally with a role. The user is re-read on every
 * request, so deletions, role changes and suspensions apply at once.
 */
export function requireAuth(role?: Role) {
    return async <P>(req: Request<P>, res: Response, next: NextFunction) => {
        const id = tokenUserId(req);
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

/** Note who is signing in when a valid token is sent, without requiring one. */
export function optionalAuth<P>(req: Request<P>, res: Response, next: NextFunction) {
    res.locals.userId = tokenUserId(req) ?? undefined;
    next();
}

/** The signed-in user's id, for routes behind requireAuth. */
export function currentUserId(res: Response): string {
    const id = res.locals.userId;
    if (id === undefined) throw new HttpError(401, "Please sign in to continue.");
    return id;
}
