# BlogNest frontend

React + Vite app for BlogNest. See the [main README](../README.md) for setup.

```sh
npm install
npm run dev     # http://localhost:5173
npm run build   # typechecks and builds
```

On Vercel, `api/render.js` fills story pages, the explore page and 404s with
their real text and tags for search engines, link previews and AI crawlers,
and serves `/sitemap.xml` and `/llms.txt` from the live API. The routes are
in `vercel.json`; the HTML is built in `server/seo.js`.
