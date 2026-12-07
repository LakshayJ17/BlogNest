import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

// index.html (or api/render.js) ships default tags for crawlers and link previews.
// Drop them so each page's own tags are the only ones once the app runs.
document.querySelectorAll("[data-seo]").forEach((el) => el.remove());

const app = (
  <HelmetProvider>
    <App />
  </HelmetProvider>
);

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    {GOOGLE_CLIENT_ID ? <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{app}</GoogleOAuthProvider> : app}
  </StrictMode>,
);
