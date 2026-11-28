import { Request } from "express";
import { isIP } from "net";
import { env } from "../env";

/**
 * The visitor's IP address, for rate limits and the captcha check. Uses the
 * proxy header from CLIENT_IP_HEADER when it holds a valid address, and
 * otherwise Express's req.ip (see TRUST_PROXY).
 */
export function clientIp(req: Request): string {
    if (env.clientIpHeader) {
        const value = req.headers[env.clientIpHeader];
        if (typeof value === "string" && isIP(value.trim())) return value.trim();
    }
    return req.ip ?? "";
}
