// Builds what search engines, link previews and AI crawlers see before any
// JavaScript runs: page tags, structured data, readable text, the sitemap and
// llms.txt. Used by api/render.js. Pure functions, no network.

export const SITE_URL = "https://blognest.bylakshayjain.online";
export const SITE_NAME = "BlogNest";
export const SHARE_IMAGE = `${SITE_URL}/og-image.png`;
export const TAGLINE = "A blogging platform for people with something to say";
export const HOME_DESCRIPTION =
  "Write in a clean editor, get an AI first draft when the page is blank, and publish to readers who can summarize any story in one click.";
export const EXPLORE_DESCRIPTION =
  "Read stories on BlogNest about technology, music, sports, space, entertainment, and hobbies, written by the community.";
const AI_LABEL = "AI Generated";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== "#") return NAMED[entity.toLowerCase()] ?? match;
    const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Text of an HTML fragment, with tags turned into spaces so words don't run together. */
export function plainText(html) {
  return decodeEntities(String(html ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Shortens text to at most `max` characters, at a word break when there is one. */
export function summarize(text, max = 160) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}...`;
}

/** First https image in a story, for link previews. */
export function firstImage(html) {
  for (const [, src] of String(html ?? "").matchAll(/<img\b[^>]*?\bsrc="([^"]+)"/gi)) {
    const url = decodeEntities(src);
    if (url.length > 2048) continue;
    try {
      if (new URL(url).protocol === "https:") return url;
    } catch {
      // not a usable URL
    }
  }
  return null;
}

const BLOCKS = /<(h[1-6]|p|li|blockquote|pre|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/gi;

/**
 * The story as plain, safe HTML: headings, paragraphs, lists and quotes, with
 * every piece of text escaped. Crawlers only need the words, so links,
 * images and formatting are dropped.
 */
export function readableHtml(html) {
  const out = [];
  let list = false;
  for (const [, rawTag, inner] of String(html ?? "").matchAll(BLOCKS)) {
    const text = plainText(inner);
    if (!text) continue;
    const tag = rawTag.toLowerCase();
    if (tag === "li" && !list) out.push("<ul>");
    if (tag !== "li" && list) out.push("</ul>");
    list = tag === "li";
    const t = escapeHtml(text);
    if (/^h[1-3]$/.test(tag)) out.push(`<h2>${t}</h2>`);
    else if (/^h[4-6]$/.test(tag)) out.push(`<h3>${t}</h3>`);
    else if (tag === "li") out.push(`<li>${t}</li>`);
    else if (tag === "blockquote") out.push(`<blockquote><p>${t}</p></blockquote>`);
    else if (tag === "pre") out.push(`<pre>${t}</pre>`);
    else out.push(`<p>${t}</p>`);
  }
  if (list) out.push("</ul>");
  if (out.length === 0) {
    const text = plainText(html);
    if (text) out.push(`<p>${escapeHtml(text)}</p>`);
  }
  return out.join("\n");
}

const longDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const isoDay = (iso) => new Date(iso).toISOString().slice(0, 10);
const storyUrl = (id) => `${SITE_URL}/blog/${encodeURIComponent(id)}`;
const jsonLd = (data) =>
  `<script type="application/ld+json" data-seo>${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" data-seo />`;

/** The shared tag set for a page. Every tag carries data-seo so the app can drop it on start. */
function pageTags({ description, url, type = "website", title, image = SHARE_IMAGE, imageAlt, noindex, extra = [] }) {
  const tags = [meta("name", "description", description)];
  if (noindex) tags.push(meta("name", "robots", "noindex"));
  if (url) tags.push(`<link rel="canonical" href="${escapeHtml(url)}" data-seo />`);
  tags.push(meta("property", "og:type", type), meta("property", "og:title", title), meta("property", "og:description", description));
  if (url) tags.push(meta("property", "og:url", url));
  tags.push(meta("property", "og:image", image));
  if (image === SHARE_IMAGE) {
    tags.push(meta("property", "og:image:width", "1200"), meta("property", "og:image:height", "630"));
  }
  tags.push(meta("property", "og:image:alt", imageAlt ?? `${SITE_NAME}: ${TAGLINE}`));
  tags.push(meta("name", "twitter:card", "summary_large_image"));
  return [...tags, ...extra].join("\n  ");
}

const moreLinks = `<p><a href="/blogs">Explore more stories</a> or <a href="/signup">start writing on ${SITE_NAME}</a>.</p>`;

/** Story page: tags, BlogPosting data and the story text. */
export function storyPage(post) {
  const text = plainText(post.content);
  const description = summarize(text) || `Read this story on ${SITE_NAME}.`;
  const url = storyUrl(post.id);
  const image = firstImage(post.content) ?? SHARE_IMAGE;
  const author = post.author?.name || "A BlogNest writer";
  const topics = (post.labels ?? []).filter((l) => l !== AI_LABEL);
  const aiAssisted = (post.labels ?? []).includes(AI_LABEL);

  const extra = [meta("name", "author", author), meta("property", "article:published_time", post.date)];
  for (const topic of topics) extra.push(meta("property", "article:tag", topic));
  extra.push(
    jsonLd({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description,
      image: [image],
      datePublished: post.date,
      author: { "@type": "Person", name: author },
      publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      url,
      inLanguage: "en",
      ...(topics.length ? { keywords: topics.join(", "), articleSection: topics[0] } : {}),
    })
  );

  const facts = [`By ${escapeHtml(author)}`, `Published ${longDate(post.date)}`];
  if (post.readingMinutes) facts.push(`${post.readingMinutes} min read`);
  const body = [
    "<article>",
    `<h1>${escapeHtml(post.title)}</h1>`,
    `<p>${facts.join(". ")}.</p>`,
    topics.length ? `<p>Topics: ${topics.map(escapeHtml).join(", ")}.</p>` : "",
    aiAssisted ? "<p>This story was written with AI help.</p>" : "",
    readableHtml(post.content),
    "</article>",
    moreLinks,
  ].filter(Boolean);

  return {
    title: `${post.title} | ${SITE_NAME}`,
    head: pageTags({ description, url, type: "article", title: post.title, image, imageAlt: post.title, extra }),
    body: body.join("\n"),
  };
}

/** Explore page: the newest stories as plain links. */
export function explorePage(posts) {
  const url = `${SITE_URL}/blogs`;
  const items = posts.map(
    (p) =>
      `<li><a href="/blog/${escapeHtml(encodeURIComponent(p.id))}">${escapeHtml(p.title)}</a>. ` +
      `By ${escapeHtml(p.author?.name || "a BlogNest writer")}, ${longDate(p.date)}.` +
      (p.excerpt ? ` ${escapeHtml(summarize(plainText(p.excerpt), 200))}` : "") +
      "</li>"
  );
  const extra = [
    jsonLd({
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Explore stories",
      description: EXPLORE_DESCRIPTION,
      url,
      isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${SITE_URL}/` },
      hasPart: posts.map((p) => ({
        "@type": "BlogPosting",
        headline: p.title,
        url: storyUrl(p.id),
        datePublished: p.date,
        author: { "@type": "Person", name: p.author?.name || "A BlogNest writer" },
      })),
    }),
  ];
  return {
    title: `Explore stories | ${SITE_NAME}`,
    head: pageTags({ description: EXPLORE_DESCRIPTION, url, title: `Explore stories | ${SITE_NAME}`, extra }),
    body: [
      "<main>",
      "<h1>Explore stories</h1>",
      `<p>${escapeHtml(EXPLORE_DESCRIPTION)}</p>`,
      items.length ? `<ul>\n${items.join("\n")}\n</ul>` : "<p>No stories yet.</p>",
      `<p><a href="/signup">Start writing on ${SITE_NAME}</a>.</p>`,
      "</main>",
    ].join("\n"),
  };
}

export function notFoundPage() {
  const description = "This page doesn't exist. It may have been deleted, or the link is wrong.";
  return {
    title: `Page not found | ${SITE_NAME}`,
    head: pageTags({ description, title: `Page not found | ${SITE_NAME}`, noindex: true }),
    body: `<main>\n<h1>Page not found</h1>\n<p>${escapeHtml(description)}</p>\n${moreLinks}\n</main>`,
  };
}

/** Puts a page's title, tags and text into the built index.html. */
export function fillShell(shell, page) {
  return shell
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(page.title)}</title>`)
    .replace(/<!-- seo:start -->[\s\S]*?<!-- seo:end -->/, () => `<!-- seo:start -->\n  ${page.head}\n  <!-- seo:end -->`)
    .replace(
      /<!-- content:start -->[\s\S]*?<!-- content:end -->/,
      () => `<!-- content:start -->\n  <noscript>\n${page.body}\n  </noscript>\n  <!-- content:end -->`
    );
}

export function sitemapXml(posts) {
  const newest = posts.reduce((max, p) => (p.date > max ? p.date : max), "");
  const entry = (loc, lastmod) =>
    `  <url>\n    <loc>${escapeHtml(loc)}</loc>${lastmod ? `\n    <lastmod>${isoDay(lastmod)}</lastmod>` : ""}\n  </url>`;
  const entries = [entry(`${SITE_URL}/`, newest), entry(`${SITE_URL}/blogs`, newest), ...posts.map((p) => entry(storyUrl(p.id), p.date))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`;
}

/** llms.txt: a plain summary of the site for AI tools, with the newest stories. */
export function llmsTxt(posts) {
  const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${TAGLINE}. ${HOME_DESCRIPTION}`,
    "",
    `${SITE_NAME} is a community blogging site. Writers sign up with email or Google, write in a rich editor, save drafts, and publish stories under topics: Technology, Music, Sports, Space, Entertainment and Hobby. When the page is blank, the editor can write a first draft from a title. Stories written with AI help carry an "AI Generated" label. Readers can browse and search every story, sort by newest or most liked, like stories, share them, and get a short AI summary of any story. Admins review reported stories.`,
    "",
    "## Main pages",
    "",
    `- [Home](${SITE_URL}/): what ${SITE_NAME} is, with popular and new stories`,
    `- [Explore stories](${SITE_URL}/blogs): every published story, with search, topic filters and sorting`,
    `- [Create an account](${SITE_URL}/signup): start writing`,
    `- [Sitemap](${SITE_URL}/sitemap.xml): every public page`,
  ];
  if (posts.length) {
    lines.push("", "## Recent stories", "");
    for (const p of posts) {
      const excerpt = p.excerpt ? `: ${summarize(oneLine(plainText(p.excerpt)), 200)}` : "";
      lines.push(`- [${oneLine(p.title).replace(/[[\]]/g, "")}](${storyUrl(p.id)})${excerpt} (by ${oneLine(p.author?.name || "a BlogNest writer")}, ${isoDay(p.date)})`);
    }
  }
  return `${lines.join("\n")}\n`;
}
