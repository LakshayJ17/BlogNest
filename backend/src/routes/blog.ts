import { Router, type Request } from "express";
import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { HttpError, parseInput } from "../lib/errors";
import {
    AI_LABEL,
    aiPostSchema,
    aiSummarySchema,
    listPostsQuerySchema,
    MAX_CONTENT_LENGTH,
    MAX_LIST_POSTS,
    postSchema,
    type PostInput,
} from "../lib/validation";
import { readingMinutes, sanitizePostHtml, tidyPunctuation, toPlainText, withPreview } from "../lib/html";
import { aiEnabled, generateArticle, isContentFlagged, streamSummary } from "../lib/ai";
import { currentUserId, optionalAuth, requireAuth } from "../middleware";
import { limits } from "../rate-limiters";

export const blogRouter = Router();

/** Posts anyone can see: published, by an account that isn't suspended. */
export const publicPost = { status: "published", author: { suspendedAt: null } } satisfies Prisma.PostWhereInput;

const listSelect = {
    id: true,
    title: true,
    content: true,
    date: true,
    status: true,
    labels: true,
    authorId: true,
    author: { select: { name: true, avatar: true, bio: true } },
    _count: { select: { likes: true } },
} satisfies Prisma.PostSelect;

/** Clean, size-check and (when going public) moderate a post, returning what to save. */
async function postData({ title, content, labels, status }: PostInput) {
    const clean = sanitizePostHtml(content);
    if (clean.length > MAX_CONTENT_LENGTH) throw new HttpError(413, "Your post is too long. Try splitting it into two.");
    const text = toPlainText(clean);
    if (text === "" && !/<img\s/i.test(clean)) throw new HttpError(400, "Write something before saving.");
    if (status === "published" && (await isContentFlagged(title, text))) {
        throw new HttpError(422, "This post seems to break our content guidelines, so it wasn't published. Please edit it and try again.");
    }
    return { title, content: clean, labels, status, isAIGenerated: labels.includes(AI_LABEL) };
}

/** True when the Prisma error is a unique-constraint clash (the row already exists). */
const isDuplicate = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// Public feed: paginated, searchable, filterable. One extra row says whether there is a next page.
blogRouter.get("/bulk", limits.read, async (req, res) => {
    const { q, label, sort, page, limit } = parseInput(listPostsQuerySchema, req.query);
    const rows = await prisma.post.findMany({
        where: {
            ...publicPost,
            ...(q === undefined ? {} : { OR: [{ title: { contains: q, mode: "insensitive" } }, { content: { contains: q, mode: "insensitive" } }] }),
            ...(label === undefined ? {} : { labels: { has: label } }),
        },
        orderBy: sort === "popular" ? [{ likes: { _count: "desc" } }, { date: "desc" }] : [{ date: "desc" }],
        skip: (page - 1) * limit,
        take: limit + 1,
        select: listSelect,
    });
    res.json({ posts: rows.slice(0, limit).map(withPreview), page, hasMore: rows.length > limit });
});

blogRouter.get("/drafts", requireAuth("user"), async (_req, res) => {
    const drafts = await prisma.post.findMany({
        where: { status: "draft", authorId: currentUserId(res) },
        orderBy: { date: "desc" },
        take: MAX_LIST_POSTS,
        select: listSelect,
    });
    res.json({ drafts: drafts.map(withPreview) });
});

// Create a post, as a draft or published
blogRouter.post("/", requireAuth("user"), ...limits.write, async (req, res) => {
    const data = await postData(parseInput(postSchema, req.body));
    const post = await prisma.post.create({ data: { ...data, authorId: currentUserId(res) }, select: { id: true } });
    res.status(201).json({ id: post.id, status: data.status });
});

// Edit your own post. Publishing a draft dates it to now, not to when it was started.
blogRouter.put("/:id", requireAuth("user"), ...limits.write, async (req: Request<{ id: string }>, res) => {
    const input = parseInput(postSchema, req.body);
    const post = await prisma.post.findFirst({
        where: { id: req.params.id, authorId: currentUserId(res), status: { in: ["draft", "published"] } },
        select: { id: true, status: true },
    });
    if (!post) throw new HttpError(404, "Post not found.");
    const goingPublic = post.status === "draft" && input.status === "published";
    await prisma.post.update({
        where: { id: post.id },
        data: { ...(await postData(input)), ...(goingPublic ? { date: new Date() } : {}) },
    });
    res.json({ id: post.id, status: input.status });
});

// Single post. Drafts are visible only to their author.
blogRouter.get("/:id", optionalAuth, async (req, res) => {
    const userId = res.locals.userId;
    const post = await prisma.post.findFirst({
        where: {
            id: req.params.id,
            OR: userId === undefined ? [publicPost] : [publicPost, { status: "draft", authorId: userId }],
        },
        select: { ...listSelect, isAIGenerated: true },
    });
    if (!post) throw new HttpError(404, "This post doesn't exist or has been removed.");
    // Cleaned again on read: older posts were saved before server-side cleaning existed.
    const content = sanitizePostHtml(post.content);
    res.json({ post: { ...post, content, readingMinutes: readingMinutes(toPlainText(content)) } });
});

// Author delete: the post stays in the database with status "deleted".
blogRouter.delete("/:id", requireAuth("user"), ...limits.write, async (req: Request<{ id: string }>, res) => {
    const { count } = await prisma.post.updateMany({
        where: { id: req.params.id, authorId: currentUserId(res), status: { in: ["draft", "published"] } },
        data: { status: "deleted" },
    });
    if (count === 0) throw new HttpError(404, "Post not found.");
    res.json({ success: true });
});

/** A public post's id, or a 404. */
async function findPublicPost(id: string) {
    const post = await prisma.post.findFirst({ where: { id, ...publicPost }, select: { id: true, authorId: true, content: true } });
    if (!post) throw new HttpError(404, "Post not found.");
    return post;
}

// Like or unlike. A double click can race; the unique (user, post) pair keeps one like either way.
blogRouter.post("/:id/like", requireAuth("user"), async (req, res) => {
    const where = { userId: currentUserId(res), postId: (await findPublicPost(req.params.id)).id };
    const liked = (await prisma.like.deleteMany({ where })).count === 0;
    if (liked) await prisma.like.create({ data: where }).catch((error: unknown) => {
        if (!isDuplicate(error)) throw error;
    });
    res.json({ liked, likes: await prisma.like.count({ where: { postId: where.postId } }) });
});

// One report per reader per post. The unique row makes a repeat fail and roll back the count.
blogRouter.post("/:id/report", requireAuth("user"), limits.report, async (req: Request<{ id: string }>, res) => {
    const userId = currentUserId(res);
    const post = await findPublicPost(req.params.id);
    if (post.authorId === userId) throw new HttpError(400, "You can't report your own post.");
    await prisma
        .$transaction([
            prisma.report.create({ data: { userId, postId: post.id } }),
            prisma.post.update({ where: { id: post.id }, data: { isReported: true, numberOfReports: { increment: 1 } } }),
        ])
        .catch((error: unknown) => {
            if (!isDuplicate(error)) throw error;
        });
    res.json({ reported: true });
});

// AI: write an article from a title
blogRouter.post("/ai-post", requireAuth("user"), ...limits.ai, async (req, res) => {
    const { title } = parseInput(aiPostSchema, req.body);
    res.json({ content: sanitizePostHtml(tidyPunctuation(await generateArticle(title))) });
});

// AI: streamed summary of a public post. Only the id is accepted, so this can't be used as an open AI proxy.
const SUMMARY_INPUT_LIMIT = 12_000;
const SUMMARY_CACHE_SIZE = 200;
const SUMMARY_CACHE_TTL = 24 * 60 * 60 * 1000;
/** Keyed by post id and a hash of its content, so an edited post gets a new summary. */
const summaries = new Map<string, { text: string; at: number }>();

function remember(key: string, text: string) {
    summaries.delete(key);
    summaries.set(key, { text, at: Date.now() });
    if (summaries.size > SUMMARY_CACHE_SIZE) summaries.delete(summaries.keys().next().value ?? "");
}

async function* once(text: string) {
    yield await Promise.resolve(text);
}

blogRouter.post("/ai-summary", optionalAuth, ...limits.summary, async (req, res) => {
    const post = await findPublicPost(parseInput(aiSummarySchema, req.body).postId);
    const text = toPlainText(post.content);
    if (text.length < 300) throw new HttpError(400, "This post is short enough to read in under a minute.");

    const key = `${post.id}:${createHash("sha1").update(post.content).digest("hex")}`;
    const hit = summaries.get(key);
    const cached = hit !== undefined && Date.now() - hit.at < SUMMARY_CACHE_TTL ? hit.text : null;
    if (cached === null && !aiEnabled) throw new HttpError(503, "AI summaries aren't set up on this server yet.");

    // If the reader leaves we keep generating, so the summary is cached and a
    // disconnect after the first words can't be used to bill us again and again.
    let readerLeft = false;
    res.on("close", () => {
        readerLeft = true;
    });
    const send = (data: string) => {
        if (!readerLeft) res.write(`data: ${data}\n\n`);
    };

    // Pull the first chunk before sending headers, so setup errors (rate limit,
    // provider down) still return a normal JSON error with the right status.
    const chunks = cached === null ? streamSummary(text.slice(0, SUMMARY_INPUT_LIMIT)) : once(cached);
    let next = await chunks.next();
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });

    let full = "";
    try {
        for (; next.done !== true; next = await chunks.next()) {
            full += next.value;
            send(JSON.stringify({ content: next.value }));
        }
        if (full.trim() !== "") remember(key, full.trim());
    } catch (error) {
        console.error("[ai] summary stream failed:", error);
        send(JSON.stringify({ error: "The summary was interrupted. Please try again." }));
    }
    send("[DONE]");
    res.end();
});
