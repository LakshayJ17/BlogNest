import { useCallback, useEffect, useRef, useState } from "react";
import { SparkleIcon as Sparkle, XIcon as X } from "@phosphor-icons/react";
import { API_BASE } from "../lib/api";
import { readToken } from "../lib/session";
import { tidyPunctuation } from "../lib/content";

/** Only the states that have text carry it, so the skeleton and the error can't show stale text. */
type Summary = { state: "loading" } | { state: "streaming" | "done"; text: string } | { state: "error"; message: string };

const FALLBACK = "Couldn't create a summary right now.";

/** The `data:` payloads of a server-sent event stream. Events end with a blank line. */
async function* eventData(body: ReadableStream<Uint8Array>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const events = (buffer + value).split("\n\n");
    buffer = events.pop() ?? ""; // a partial event waits for the next chunk
    yield* events
      .map((e) => e.trim())
      .filter((e) => e.startsWith("data:"))
      .map((e) => e.slice(5).trim());
  }
}

/** Streams an AI summary of a published post (server-sent events). */
export function AISummary({ postId, onClose }: { postId: string; onClose: () => void }) {
  const [summary, setSummary] = useState<Summary>({ state: "loading" });
  const controllerRef = useRef<AbortController | null>(null);

  const run = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setSummary({ state: "loading" });

    try {
      const token = readToken();
      const response = await fetch(`${API_BASE}/blog/ai-summary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ postId }),
        signal: controller.signal,
      });
      if (!response.ok || response.body === null) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? FALLBACK);
      }

      let text = "";
      for await (const payload of eventData(response.body)) {
        if (payload === "[DONE]") break;
        const data = JSON.parse(payload) as {
          content?: string;
          error?: string;
        };
        if (data.error !== undefined) throw new Error(data.error);
        text += data.content ?? "";
        if (text) setSummary({ state: "streaming", text });
      }
      setSummary({ state: "done", text });
    } catch (err) {
      if (!controller.signal.aborted)
        setSummary({
          state: "error",
          message: err instanceof Error ? err.message : FALLBACK,
        });
    }
  }, [postId]);

  useEffect(() => {
    void run();
    return () => controllerRef.current?.abort();
  }, [run]);

  return (
    <section
      aria-label="AI summary"
      aria-live="polite"
      aria-busy={summary.state === "loading" || summary.state === "streaming"}
      className="relative rounded-lg border border-[#cfe8d7] bg-accent-soft/70 px-6 py-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-[0.12em] text-accent uppercase">
          <Sparkle size={13} weight="fill" aria-hidden="true" />
          AI summary
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close summary"
          className="focus-ring flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-accent transition-colors hover:bg-accent-soft"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {summary.state === "loading" && (
        <div className="mt-4 animate-pulse space-y-2" aria-hidden="true">
          <div className="h-3 w-full rounded-full bg-[#cfe8d7]" />
          <div className="h-3 w-11/12 rounded-full bg-[#cfe8d7]" />
          <div className="h-3 w-4/5 rounded-full bg-[#cfe8d7]" />
        </div>
      )}

      {(summary.state === "streaming" || summary.state === "done") && (
        <p className="mt-3 font-serif text-[1.0625rem] leading-relaxed text-ink-soft">
          {tidyPunctuation(summary.text)}
          {summary.state === "streaming" && (
            <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-[3px] animate-pulse bg-accent align-middle" />
          )}
        </p>
      )}

      {summary.state === "error" && (
        <div className="mt-3 text-sm text-ink-soft">
          <p>{summary.message}</p>
          <button
            type="button"
            onClick={() => void run()}
            className="focus-ring mt-2 cursor-pointer rounded-sm font-medium text-accent underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {summary.state === "done" && (
        <p className="mt-3 font-mono text-[11px] text-accent/80">Written by AI. It can miss nuance.</p>
      )}
    </section>
  );
}
