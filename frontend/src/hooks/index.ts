import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage, isStatus } from "../lib/api";
import type { PostPreview } from "../lib/types";

/** The state of data loaded from the API. Only "ready" has data, so it can't be read early. */
export type Load<T> =
  { state: "loading" } | { state: "notFound" } | { state: "error"; message: string } | { state: "ready"; data: T };

type Params = Record<string, string | number | undefined>;

/** GET once more after a failure: the database may be waking up. Not after a 404 or a cancel. */
async function getWithRetry<T>(path: string, params: Params, signal: AbortSignal): Promise<T> {
  const get = async () => (await api.get<T>(path, { params, signal })).data;
  try {
    return await get();
  } catch (error) {
    if (isStatus(error, 404) || axios.isCancel(error)) throw error;
    return get();
  }
}

/**
 * GET `path` (null waits). Cancels superseded requests and retries once quietly.
 * `retry` reloads from scratch; `refresh` reloads in the background, keeping the
 * current data on screen (and on failure); `update` changes the data locally.
 */
export function useApi<T>(path: string | null, params?: Params) {
  const [load, setLoad] = useState<Load<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const quiet = useRef(false);
  const paramsKey = JSON.stringify(params ?? {});

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    const query = JSON.parse(paramsKey) as Params;
    const isQuiet = quiet.current;
    quiet.current = false;
    if (!isQuiet) setLoad({ state: "loading" });
    getWithRetry<T>(path, query, controller.signal).then(
      (data) => setLoad({ state: "ready", data }),
      (error: unknown) => {
        if (axios.isCancel(error) || isQuiet) return;
        setLoad(isStatus(error, 404) ? { state: "notFound" } : { state: "error", message: getErrorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [path, paramsKey, attempt]);

  const update = useCallback((change: (data: T) => T) => {
    setLoad((current) => (current.state === "ready" ? { state: "ready", data: change(current.data) } : current));
  }, []);

  const refresh = useCallback(() => {
    quiet.current = true;
    setAttempt((n) => n + 1);
  }, []);

  return { load, retry: () => setAttempt((n) => n + 1), refresh, update };
}

interface FeedPage {
  posts: PostPreview[];
  page: number;
  hasMore: boolean;
}

/** The public feed, one page at a time. "Load more" appends the next page. */
export function useFeed(filters: { q?: string; label?: string; sort?: "latest" | "popular"; limit?: number }) {
  const params = {
    q: filters.q?.trim() || undefined,
    label: filters.label || undefined,
    sort: filters.sort ?? "latest",
    limit: filters.limit ?? 12,
  };
  const { load, retry, update } = useApi<FeedPage>("/blog/bulk", params);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");

  const loadMore = async () => {
    if (load.state !== "ready" || !load.data.hasMore || loadingMore) return;
    setLoadingMore(true);
    setMoreError("");
    try {
      const next = (
        await api.get<FeedPage>("/blog/bulk", {
          params: { ...params, page: load.data.page + 1 },
        })
      ).data;
      update((current) => {
        const seen = new Set(current.posts.map((p) => p.id));
        return {
          ...next,
          posts: [...current.posts, ...next.posts.filter((p) => !seen.has(p.id))],
        };
      });
    } catch (error) {
      setMoreError(getErrorMessage(error, "Couldn't load more stories."));
    } finally {
      setLoadingMore(false);
    }
  };

  const removePost = (id: string) =>
    update((current) => ({
      ...current,
      posts: current.posts.filter((p) => p.id !== id),
    }));
  return { load, retry, loadMore, loadingMore, moreError, removePost };
}

/** Debounce a fast-changing value, e.g. a search box. */
export function useDebounced<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
