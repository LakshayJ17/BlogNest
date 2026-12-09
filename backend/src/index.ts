import { env } from "./env";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { Prisma } from "@prisma/client";
import { userRouter } from "./routes/user";
import { blogRouter } from "./routes/blog";
import { adminRouter } from "./routes/admin";
import { HttpError } from "./lib/errors";
import { limits } from "./rate-limiters";
import { sameOriginWrites } from "./middleware";
const app = express();

// Render runs the app behind a proxy (TRUST_PROXY). On Render the visitor's real
// IP comes from Cloudflare's header instead (see lib/client-ip.ts).
app.set("trust proxy", env.trustProxy);
app.use(helmet());
app.use(
    cors({
        origin: env.corsOrigins,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        allowedHeaders: ["Content-Type", "Authorization"],
        // Lets the browser send the session cookie. Safe only because origin is an exact list.
        credentials: true,
        maxAge: 600,
    })
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
    res.status(200).send("OK");
});

app.use("/api", limits.api);
app.use("/api", sameOriginWrites);
app.use("/api/v1/user", userRouter);
app.use("/api/v1/blog", blogRouter);
app.use("/api/v1/admin", adminRouter);

app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
});

/** The JSON reply for an error. Never leaks stack traces or database details. */
function errorReply(err: unknown): { status: number; error: string; code?: string } {
    if (err instanceof HttpError) return { status: err.status, error: err.message, code: err.code };
    // Body parser errors carry a type.
    const type = (err as { type?: unknown } | null)?.type;
    if (type === "entity.too.large") return { status: 413, error: "That's too much content to save at once." };
    if (type === "entity.parse.failed") return { status: 400, error: "Invalid request body." };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return { status: 404, error: "Not found." };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { status: 409, error: "That already exists." };
    console.error(err);
    return { status: 500, error: "Something went wrong. Please try again." };
}

// Express 5 forwards rejected promises here.
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
        next(err);
        return;
    }
    const { status, ...body } = errorReply(err);
    res.status(status).json(body);
});

app.listen(env.port, () => {
    console.log(`Express server running on port ${env.port}`);
});
