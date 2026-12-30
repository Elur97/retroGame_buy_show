import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// PWA: cache the app shell only. Dataset JSON is network-only so every
// load still shows the newest published prices (no-store requirement).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  // A stale shell means an old JS bundle — users kept seeing the old
  // full-screen loading screen after a deploy that fixed it. When a
  // new worker takes over an already-controlled page, reload once so
  // the fresh shell (and its bundled initial data) is what runs.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
    try {
      if (sessionStorage.getItem("kaitori-sw-reloaded")) return;
      sessionStorage.setItem("kaitori-sw-reloaded", "1");
    } catch {
      // Storage unavailable: the in-memory flag still prevents loops
      // within this page load.
    }
    reloading = true;
    window.location.reload();
  });
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: "none" })
    .then((registration) => registration.update())
    .catch(() => {});
}
