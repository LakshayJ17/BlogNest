import type { Request } from "express";
import { isIP } from "net";
import { env } from "../env";

/**
 * The visitor's IP address, for rate limits and the captcha check. Uses
 * Cloudflare's header on Render when it holds a valid address (see env.ts),
 * and otherwise Express's req.ip.
 */
export function clientIp(req: Request): string {
    if (env.clientIpHeader) {
        const value = req.headers[env.clientIpHeader];
        if (typeof value === "string" && isIP(value.trim()) !== 0) return value.trim();
    }
    return req.ip ?? "";
}
