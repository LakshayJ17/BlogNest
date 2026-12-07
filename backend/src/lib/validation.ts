import { z } from "zod";

export const POST_LABELS = ["Technology", "Music", "Sports", "Space", "Entertainment", "Hobby", "AI Generated"] as const;
export const AI_LABEL = "AI Generated";

export const MAX_TITLE_LENGTH = 150;
// Checked on the cleaned HTML too (cleaning can grow text: "&" becomes "&amp;"). About 20,000 words.
export const MAX_CONTENT_LENGTH = 150_000;
// Most posts returned by one list call (drafts, profile).
export const MAX_LIST_POSTS = 100;

/** A string field with a clear message when it is missing or not text. */
const text = (label: string) =>
    z.string({ error: (issue) => (issue.input === undefined ? `${label} is required` : `${label} must be text`) });

const email = text("Email").trim().toLowerCase().max(254, "Email is too long").pipe(z.email("Enter a valid email address"));
const captchaToken = z.string().max(2048, "Invalid security check").optional();

export const signupSchema = z.object({
    name: z.string().trim().max(60, "Name must be at most 60 characters").optional(),
    email,
    password: text("Password")
        .min(8, "Password must be at least 8 characters")
        .max(128, "Password must be at most 128 characters")
        .regex(/[a-z]/, "Password needs a lowercase letter")
        .regex(/[A-Z]/, "Password needs an uppercase letter")
        .regex(/\d/, "Password needs a number")
        .regex(/[^A-Za-z0-9]/, "Password needs a special character"),
    captchaToken,
});

// Sign-in skips the new-password rules, so older accounts aren't locked out.
export const signinSchema = z.object({
    email,
    password: text("Password").min(1, "Password is required").max(128, "Incorrect email or password"),
    captchaToken,
});

export const googleAuthSchema = z.object({ credential: text("Google credential").min(1).max(4096) });

const title = text("Title").trim().min(1, "Title is required").max(MAX_TITLE_LENGTH, `Title must be at most ${MAX_TITLE_LENGTH} characters`);

/** A new post or an edit: the whole post, and whether it is a draft or public. */
export const postSchema = z.object({
    title,
    content: text("Content").min(1, "Content is required").max(MAX_CONTENT_LENGTH, "Your post is too long"),
    labels: z
        .array(z.enum(POST_LABELS, { error: "Unknown label" }))
        .max(POST_LABELS.length)
        .default([])
        .transform((labels) => [...new Set(labels)]),
    status: z.enum(["draft", "published"]),
});
export type PostInput = z.output<typeof postSchema>;

export const aiPostSchema = z.object({ title: title.min(3, "Write a slightly longer title first") });
export const aiSummarySchema = z.object({ postId: text("Post id").trim().min(1).max(64) });

/** A query parameter: an empty string counts as missing. */
const query = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (value === "" ? undefined : value), schema);

export const listPostsQuerySchema = z.object({
    q: query(z.string().trim().max(100, "Search is too long").optional()),
    label: query(z.enum(POST_LABELS, { error: "Unknown label" }).optional()),
    sort: query(z.enum(["latest", "popular"]).default("latest")),
    page: query(z.coerce.number().int().min(1).max(500).default(1)),
    limit: query(z.coerce.number().int().min(1).max(50).default(12)),
});

export const adminUsersQuerySchema = z.object({
    filter: query(z.enum(["newest", "suspended"], { error: "Unknown filter" }).default("newest")),
});

export const analyticsQuerySchema = z.object({
    days: query(z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30)),
});
