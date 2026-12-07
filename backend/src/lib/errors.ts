import type { z } from "zod";

/** An error with an HTTP status. The error handler sends it as `{ error, code? }`. */
export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly code?: "account_suspended"
    ) {
        super(message);
    }
}

/** Parse input with a zod schema, or throw a 400 with the first readable issue. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
    const result = schema.safeParse(input);
    if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? "Invalid input");
    return result.data;
}
