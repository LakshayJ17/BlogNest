import type { Request, Response } from "express";
import { rateLimit, ipKeyGenerator, type Options } from "express-rate-limit";
import { clientIp } from "../lib/client-ip";

/**
 * "ip" keys by the visitor's network (IPv6 grouped by /56, so one home can't
 * rotate addresses). "user" keys by the signed-in account, so the limiter must
 * come after requireAuth; it falls back to the network for signed-out readers.
 */
type Key = "ip" | "user";

const ipKey = (req: Request) => ipKeyGenerator(clientIp(req));

function limiter(minutes: number, limit: number, error: string, key: Key = "ip", extra: Partial<Options> = {}) {
    return rateLimit({
        windowMs: minutes * 60_000,
        limit,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error },
        keyGenerator: (req: Request, res: Response) => (key === "user" ? res.locals.userId : undefined) ?? ipKey(req),
        ...extra,
    });
}

// Costly routes pair a per-account limit with a per-network one, so one person
// with many accounts can't drain the shared AI budget.
export const limits = {
    api: limiter(15, 300, "Too many requests. Please slow down and try again shortly."),
    // Only failed attempts count, so normal use never hits it.
    signin: limiter(15, 10, "Too many sign-in attempts. Please try again in 15 minutes.", "ip", {
        skipSuccessfulRequests: true,
    }),
    signup: limiter(60, 5, "Too many accounts created from this network. Please try again later."),
    read: limiter(1, 60, "Too many requests. Please wait a moment."),
    write: [
        limiter(10, 60, "Too many saves from this network. Please wait a few minutes."),
        limiter(10, 30, "You're saving very quickly. Please wait a few minutes.", "user"),
    ],
    ai: [
        limiter(60, 15, "This network has reached the AI writing limit for now. Please try again later."),
        limiter(60, 5, "You've reached the AI writing limit (5 per hour). Please try again later.", "user"),
    ],
    summary: [
        limiter(60, 60, "This network has reached the summary limit for now. Please try again later."),
        limiter(60, 20, "You've reached the summary limit for now. Please try again later.", "user"),
    ],
    report: limiter(60, 10, "You've sent a lot of reports. Please try again later.", "user"),
};
