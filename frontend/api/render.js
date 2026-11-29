// Serves story pages, the explore page, 404s, the sitemap and llms.txt with
// their real content in the HTML, so search engines, link previews and AI
// crawlers that don't run JavaScript still see the page. vercel.json routes
// those paths here. The app then loads and takes over as usual.
import {
  explorePage,
  fillShell,
  llmsTxt,
  notFoundPage,
  sitemapXml,
  storyPage,
} from "../server/seo.js";

const API = `${(process.env.VITE_BACKEND_URL || "https://blognest-backend-yxsq.onrender.com").replace(/\/+$/, "")}/api/v1`;

// Crawlers get more time to wait for a sleeping backend; people get the app quickly.
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|whatsapp|telegram|discord|slack|linkedin|pinterest|gpt|claude|perplexity|bytespider|applebot|google-extended/i;
const PERSON_WAIT = 2_000;
const BOT_WAIT = 20_000;
const LIST_WAIT = 25_000;
const STORY_ID = /^[A-Za-z0-9-]{1,64}$/;

const CACHE = {
  page: "public, max-age=0, s-maxage=300, stale-while-revalidate=600",
  list: "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800",
  none: "no-store",
};

// The built index.html. Each deployment runs its own copy of this function, so
// caching it here can't serve another deployment's asset names.
let shell;
function loadShell(origin) {
  if (!shell) {
    shell = fetch(`${origin}/index.html`, { signal: AbortSignal.timeout(5_000) }).then(async (res) => {
      const html = await res.text();
      if (!res.ok || !html.includes('<div id="root">')) throw new Error(`index.html returned ${res.status}`);
      return html;
    });
    shell.catch(() => {
      shell = undefined;
    });
  }
  return shell;
}

async function api(path, wait) {
  const res = await fetch(API + path, {
    headers: { Accept: "application/json", "User-Agent": "BlogNest-Web" },
    signal: AbortSignal.timeout(wait),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API returned ${res.status}`);
  return res.json();
}

async function publishedPosts({ maxPages, wait }) {
  const posts = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await api(`/blog/bulk?page=${page}&limit=50`, wait);
    posts.push(...(data?.posts ?? []));
    if (!data?.hasMore) break;
  }
  return posts;
}

const respond = (body, status, type, cache, extra = {}) =>
  new Response(body, { status, headers: { "Content-Type": type, "Cache-Control": cache, ...extra } });
const html = (body, status, cache, extra) => respond(body, status, "text/html; charset=utf-8", cache, extra);

async function story(template, id, wait) {
  if (!id || !STORY_ID.test(id)) return html(fillShell(template, notFoundPage()), 404, CACHE.none, { "X-Robots-Tag": "noindex" });
  try {
    const data = await api(`/blog/${id}`, wait);
    // Missing, deleted, hidden and draft stories (drafts load for their owner in the app).
    if (!data?.post || data.post.status !== "published") {
      return html(fillShell(template, notFoundPage()), 404, CACHE.none, { "X-Robots-Tag": "noindex" });
    }
    return html(fillShell(template, storyPage(data.post)), 200, CACHE.page);
  } catch {
    // Backend asleep or down: send the plain app, which shows its own loading state.
    return html(template, 200, CACHE.none);
  }
}

async function explore(template, wait) {
  try {
    const posts = await publishedPosts({ maxPages: 1, wait });
    return html(fillShell(template, explorePage(posts)), 200, CACHE.page);
  } catch {
    return html(template, 200, CACHE.none);
  }
}

async function sitemap() {
  try {
    const posts = await publishedPosts({ maxPages: 200, wait: LIST_WAIT });
    return respond(sitemapXml(posts), 200, "application/xml; charset=utf-8", CACHE.list);
  } catch {
    return respond("Sitemap is temporarily unavailable.\n", 503, "text/plain; charset=utf-8", CACHE.none, { "Retry-After": "600" });
  }
}

async function llms() {
  try {
    const posts = await publishedPosts({ maxPages: 1, wait: LIST_WAIT });
    return respond(llmsTxt(posts), 200, "text/plain; charset=utf-8", CACHE.list);
  } catch {
    return respond(llmsTxt([]), 200, "text/plain; charset=utf-8", "public, max-age=0, s-maxage=300");
  }
}

export async function GET(request) {
  const url = new URL(request.url, `https://${request.headers.get("host") ?? "localhost"}`);
  const page = url.searchParams.get("page");
  if (page === "sitemap") return sitemap();
  if (page === "llms") return llms();

  let template;
  try {
    template = await loadShell(url.origin);
  } catch {
    return html("<!doctype html><title>BlogNest</title><p>Something went wrong. Please reload the page.</p>", 502, CACHE.none);
  }
  const wait = BOT.test(request.headers.get("user-agent") ?? "") ? BOT_WAIT : PERSON_WAIT;
  if (page === "blog") return story(template, url.searchParams.get("id"), wait);
  if (page === "blogs") return explore(template, wait);
  return html(fillShell(template, notFoundPage()), 404, CACHE.none, { "X-Robots-Tag": "noindex" });
}

export const HEAD = GET;
