import { Router } from "express";
import type { AdminActionType, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { HttpError, parseInput } from "../lib/errors";
import { withPreview } from "../lib/html";
import { adminUsersQuerySchema, AI_LABEL, analyticsQuerySchema } from "../lib/validation";
import { currentUserId, requireAuth } from "../middleware";
import { publicPost } from "./blog";

export const adminRouter = Router();
adminRouter.use(requireAuth("admin"));

/**
 * Record a moderation action inside the same transaction as the change, so a
 * change can't happen without its log entry. `details` is a snapshot, so the
 * log stays readable after the post or account is gone.
 */
function logAction(
    tx: Prisma.TransactionClient,
    adminId: string,
    entry: { action: AdminActionType; postId?: string; targetUserId?: string; details: Prisma.InputJsonObject }
) {
    return tx.adminAction.create({ data: { adminId, ...entry } });
}

// Site analytics: totals, one row per UTC day (today included), topics, top stories and writers.
adminRouter.get("/analytics", async (req, res) => {
    const { days } = parseInput(analyticsQuerySchema, req.query);
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (days - 1));
    const recent = { gte: since };

    const [[members, newMembers, writers, suspended, googleAccounts, published, drafts, aiAssisted, likes, newLikes, openReports], moderation, daily, topics, topStories, topWriters] =
        await Promise.all([Promise.all([
            prisma.user.count(),
            prisma.user.count({ where: { joinedAt: recent } }),
            prisma.user.count({ where: { suspendedAt: null, posts: { some: { status: "published" } } } }),
            prisma.user.count({ where: { suspendedAt: { not: null } } }),
            prisma.user.count({ where: { googleId: { not: null } } }),
            prisma.post.count({ where: publicPost }),
            prisma.post.count({ where: { status: "draft" } }),
            prisma.post.count({ where: { ...publicPost, labels: { has: AI_LABEL } } }),
            prisma.like.count(),
            prisma.like.count({ where: { createdAt: recent } }),
            prisma.post.count({ where: { ...publicPost, isReported: true } }),
        ]),
        prisma.adminAction.groupBy({ by: ["action"], where: { createdAt: recent }, _count: { _all: true } }),
        // generate_series gives a row for every day, including days with no activity.
        prisma.$queryRaw<{ day: string; signups: number; stories: number; likes: number }[]>`
            SELECT to_char(d, 'YYYY-MM-DD') AS day,
                (SELECT count(*)::int FROM "User" u WHERE u."joinedAt" >= d AND u."joinedAt" < d + interval '1 day') AS signups,
                (SELECT count(*)::int FROM "Post" p WHERE p.status = 'published' AND p.date >= d AND p.date < d + interval '1 day') AS stories,
                (SELECT count(*)::int FROM "Like" l WHERE l."createdAt" >= d AND l."createdAt" < d + interval '1 day') AS likes
            FROM generate_series(${since}::timestamp, ${since}::timestamp + ${days - 1} * interval '1 day', interval '1 day') AS d
            ORDER BY d`,
        prisma.$queryRaw<{ label: string; stories: number }[]>`
            SELECT label, count(*)::int AS stories
            FROM "Post" p JOIN "User" u ON u.id = p."authorId" CROSS JOIN unnest(p.labels) AS label
            WHERE p.status = 'published' AND u."suspendedAt" IS NULL
            GROUP BY label ORDER BY stories DESC, label`,
        prisma.post.findMany({
            where: publicPost,
            orderBy: [{ likes: { _count: "desc" } }, { date: "desc" }],
            take: 5,
            select: { id: true, title: true, date: true, author: { select: { name: true } }, _count: { select: { likes: true } } },
        }),
        prisma.$queryRaw<{ id: string; name: string; avatar: string | null; stories: number; likes: number }[]>`
            SELECT u.id, u.name, u.avatar, count(DISTINCT p.id)::int AS stories, count(l.id)::int AS likes
            FROM "User" u
            JOIN "Post" p ON p."authorId" = u.id AND p.status = 'published'
            LEFT JOIN "Like" l ON l."postId" = p.id
            WHERE u."suspendedAt" IS NULL
            GROUP BY u.id ORDER BY likes DESC, stories DESC, u.name
            LIMIT 5`,
    ]);

    res.json({
        days,
        totals: { members, newMembers, writers, suspended, googleAccounts, published, drafts, aiAssisted, likes, newLikes, openReports },
        moderation: Object.fromEntries(moderation.map((row) => [row.action, row._count._all])),
        daily,
        topics,
        topStories: topStories.map(({ _count, author, ...story }) => ({ ...story, author: author.name, likes: _count.likes })),
        topWriters,
    });
});

// Review queue. Stories by suspended accounts are already hidden, so they leave the queue.
adminRouter.get("/reported", async (_req, res) => {
    const posts = await prisma.post.findMany({
        where: { ...publicPost, isReported: true },
        orderBy: [{ numberOfReports: "desc" }, { date: "desc" }],
        take: 100,
        select: {
            id: true,
            title: true,
            content: true,
            date: true,
            labels: true,
            status: true,
            authorId: true,
            numberOfReports: true,
            author: { select: { name: true, avatar: true, bio: true } },
            _count: { select: { likes: true } },
        },
    });
    res.json({ posts: posts.map(withPreview) });
});

// Recent moderation actions, newest first
adminRouter.get("/actions", async (_req, res) => {
    const actions = await prisma.adminAction.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, action: true, postId: true, targetUserId: true, details: true, createdAt: true, admin: { select: { name: true } } },
    });
    res.json({ actions });
});

// Newest members, or the suspended ones
adminRouter.get("/users", async (req, res) => {
    const suspended = parseInput(adminUsersQuerySchema, req.query).filter === "suspended";
    const users = await prisma.user.findMany({
        where: suspended ? { suspendedAt: { not: null } } : {},
        orderBy: suspended ? { suspendedAt: "desc" } : { joinedAt: "desc" },
        take: 50,
        select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            joinedAt: true,
            role: true,
            suspendedAt: true,
            _count: { select: { posts: { where: { status: "published" } } } },
        },
    });
    res.json({ users });
});

/**
 * Suspend or lift a suspension. A suspended account can't sign in, its sessions
 * stop, and its stories are hidden (not changed), so lifting restores exactly
 * what was public. Repeats change nothing and log nothing. Admins can't be
 * suspended, which also stops an admin locking themselves out.
 */
async function setSuspended(adminId: string, userId: string, suspend: boolean) {
    return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true, suspendedAt: true } });
        if (!user) throw new HttpError(404, "Account not found.");
        if (suspend && user.role === "admin") throw new HttpError(400, "Admin accounts can't be suspended.");

        const suspendedAt = suspend ? new Date() : null;
        const { count } = await tx.user.updateMany({
            where: { id: user.id, suspendedAt: suspend ? null : { not: null } },
            data: { suspendedAt },
        });
        if (count === 0) return user.suspendedAt;

        const stories = await tx.post.count({ where: { authorId: user.id, status: "published" } });
        await logAction(tx, adminId, {
            action: suspend ? "suspend_user" : "unsuspend_user",
            targetUserId: user.id,
            details: { name: user.name, stories },
        });
        return suspendedAt;
    });
}

adminRouter.post("/users/:id/suspend", async (req, res) => {
    res.json({ suspendedAt: await setSuspended(currentUserId(res), req.params.id, true) });
});

adminRouter.post("/users/:id/unsuspend", async (req, res) => {
    res.json({ suspendedAt: await setSuspended(currentUserId(res), req.params.id, false) });
});

/** Change a post and log it, in one transaction. `where` must match exactly one post or this is a 404. */
async function moderatePost(adminId: string, where: Prisma.PostWhereUniqueInput, action: AdminActionType, data: Prisma.PostUpdateInput) {
    await prisma.$transaction(async (tx) => {
        const post = await tx.post.findUnique({ where, select: { id: true, title: true, authorId: true, numberOfReports: true } });
        if (!post) throw new HttpError(404, "Post not found.");
        await tx.post.update({ where: { id: post.id }, data });
        await logAction(tx, adminId, {
            action,
            postId: post.id,
            details: { title: post.title, authorId: post.authorId, reportsAtAction: post.numberOfReports },
        });
    });
}

// Keep the post up and clear its reports (the per-reader rows too, so the count and the rows agree).
adminRouter.post("/:id/dismiss", async (req, res) => {
    await moderatePost(currentUserId(res), { id: req.params.id }, "dismiss_reports", {
        isReported: false,
        numberOfReports: 0,
        reports: { deleteMany: {} },
    });
    res.json({ success: true });
});

// Take a published post down
adminRouter.delete("/:id", async (req, res) => {
    await moderatePost(currentUserId(res), { id: req.params.id, status: "published" }, "remove_post", { status: "removed" });
    res.json({ success: true });
});
