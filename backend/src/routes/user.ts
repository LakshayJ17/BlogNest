import { Router, type Response } from "express";
import bcrypt from "bcryptjs";
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import type { User } from "@prisma/client";
import { env } from "../env";
import { prisma } from "../lib/prisma";
import { HttpError, parseInput } from "../lib/errors";
import { verifyCaptcha } from "../lib/captcha";
import { clientIp } from "../lib/client-ip";
import { googleAuthSchema, MAX_LIST_POSTS, signinSchema, signupSchema } from "../lib/validation";
import { withPreview } from "../lib/html";
import { currentUserId, endSession, requireAuth, setSessionCookie, startSession, SUSPENDED_MESSAGE } from "../middleware";
import { limits } from "../rate-limiters";

export const userRouter = Router();

const BCRYPT_ROUNDS = 10;
const googleClient = env.googleClientId === "" ? null : new OAuth2Client(env.googleClientId);

// Compared against when the email is unknown, so a missing account takes as
// long to reject as a wrong password (no account discovery by timing).
const DUMMY_HASH = bcrypt.hashSync("blognest-timing-equalizer", BCRYPT_ROUNDS);

/**
 * Exact, case-insensitive email lookup (older accounts were stored as typed).
 * Not Prisma's `mode: "insensitive"`: on Postgres that is ILIKE, where "_" is a
 * wildcard, so "alice_smith@x.com" would match "alice.smith@x.com".
 */
async function findUserByEmail(email: string): Promise<User | null> {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User" WHERE lower(email) = lower(${email}) ORDER BY (email = ${email}) DESC LIMIT 1`;
    const id = rows[0]?.id;
    return id === undefined ? null : prisma.user.findUnique({ where: { id } });
}

/**
 * Sign the user in with an httpOnly cookie, unless the account is suspended. The token is
 * also returned while browser tabs from before the cookie switch are still open; remove
 * `jwt` together with Bearer support in middleware.ts.
 */
function session(res: Response, user: User) {
    if (user.suspendedAt) throw new HttpError(403, SUSPENDED_MESSAGE);
    return { jwt: startSession(res, user.id), role: user.role };
}

userRouter.post("/signup", limits.signup, async (req, res) => {
    const { name, email, password, captchaToken } = parseInput(signupSchema, req.body);
    await verifyCaptcha(captchaToken, clientIp(req), "signup");
    if (await findUserByEmail(email)) throw new HttpError(409, "An account with this email already exists. Try signing in.");

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await prisma.user.create({ data: { name: name || "Anonymous", email, hashedPassword } });
    res.status(201).json(session(res, user));
});

userRouter.post("/signin", limits.signin, async (req, res) => {
    const { email, password, captchaToken } = parseInput(signinSchema, req.body);
    // Before the account lookup, so the check costs the same for every email.
    await verifyCaptcha(captchaToken, clientIp(req), "signin");

    const user = await findUserByEmail(email);
    const matches = await bcrypt.compare(password, user?.hashedPassword ?? DUMMY_HASH);
    // One message for every failure, so the response never reveals which emails have accounts.
    // Suspension is checked only after the password matched, for the same reason.
    if (!user?.hashedPassword || !matches) throw new HttpError(401, "Incorrect email or password.");
    res.json(session(res, user));
});

/**
 * The BlogNest account for a verified Google sign-in: by Google's stable id,
 * else by email, else a new one. Never links into a password account: signup
 * doesn't verify email ownership, so whoever registered that email could keep
 * signing in to the real owner's account ("pre-hijacking").
 */
async function googleUser(google: TokenPayload & { email: string }): Promise<User> {
    const linked = await prisma.user.findUnique({ where: { googleId: google.sub } });
    if (linked) return linked;

    const existing = await findUserByEmail(google.email);
    if (!existing) {
        const name = google.name?.trim().slice(0, 60) || "Google User";
        return prisma.user.create({
            data: { email: google.email.toLowerCase(), name, googleId: google.sub, avatar: google.picture ?? null },
        });
    }
    if (existing.googleId) throw new HttpError(409, "This email is already linked to a different Google account.");
    if (existing.hashedPassword) {
        throw new HttpError(409, "An account with this email already exists. Sign in with your email and password instead.");
    }
    return prisma.user.update({ where: { id: existing.id }, data: { googleId: google.sub, avatar: existing.avatar ?? google.picture ?? null } });
}

userRouter.post("/google-auth", limits.signin, async (req, res) => {
    if (!googleClient) throw new HttpError(503, "Google sign-in isn't available right now.");
    const { credential } = parseInput(googleAuthSchema, req.body);

    // Verify with Google for BlogNest's client id. Never trust email or id sent by the browser.
    const payload = await googleClient
        .verifyIdToken({ idToken: credential, audience: env.googleClientId })
        .then((ticket) => ticket.getPayload())
        .catch(() => {
            throw new HttpError(401, "Google sign-in failed. Please try again.");
        });
    if (payload?.email === undefined || payload.email_verified !== true) {
        throw new HttpError(401, "Your Google account email isn't verified.");
    }
    res.json(session(res, await googleUser({ ...payload, email: payload.email })));
});

// Signing out clears the cookie. JavaScript can't, because it is httpOnly.
userRouter.post("/logout", (_req, res) => {
    endSession(res);
    res.json({ success: true });
});

userRouter.get("/me", requireAuth(), async (_req, res) => {
    // A browser still using a Bearer token from before the cookie switch gets the same
    // session as a cookie, so it can stop keeping the token in localStorage.
    const { session: current } = res.locals;
    if (current?.via === "bearer") setSessionCookie(res, current.token, current.expiresAt);
    const user = await prisma.user.findUnique({
        where: { id: currentUserId(res) },
        select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            bio: true,
            joinedAt: true,
            role: true,
            posts: {
                where: { status: { in: ["draft", "published"] } },
                orderBy: { date: "desc" },
                // Runs on every page load, so keep it bounded.
                take: MAX_LIST_POSTS,
                select: { id: true, title: true, content: true, status: true, labels: true, date: true, _count: { select: { likes: true } } },
            },
            likes: { select: { postId: true } },
        },
    });
    if (!user) throw new HttpError(404, "User not found.");

    const { posts, likes, ...profile } = user;
    res.json({ ...profile, posts: posts.map(withPreview), likedPostIds: likes.map((like) => like.postId) });
});
