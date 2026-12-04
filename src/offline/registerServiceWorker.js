export async function registerPosServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  const secure = window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!secure) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", {
      scope: "/", updateViaCache: "none",
    });
  } catch (error) {
    console.error("POS service worker registration failed:", error);
    return null;
  }
}
