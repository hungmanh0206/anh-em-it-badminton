"use client";

// Realtime misses what happens while the socket is down: a phone's screen off, the app in the background (Zalo open
// to message the bot), the network dropping. The socket comes back by itself, but the changes made meanwhile never
// arrive. So every live view reloads at once when the app is seen again, and whenever its channel joins again.

/** Runs `reload` when the page is shown again (screen on, back to the tab or app, network back). Returns the cleanup. */
export function onAppResume(reload: () => void) {
  if (typeof window === "undefined") return () => {};
  let last = 0;
  const run = () => {
    if (document.visibilityState !== "visible") return;
    // visibilitychange, focus and pageshow often come together: one reload.
    const now = Date.now();
    if (now - last < 1500) return;
    last = now;
    reload();
  };
  document.addEventListener("visibilitychange", run);
  window.addEventListener("focus", run);
  window.addEventListener("online", run);
  window.addEventListener("pageshow", run);
  return () => {
    document.removeEventListener("visibilitychange", run);
    window.removeEventListener("focus", run);
    window.removeEventListener("online", run);
    window.removeEventListener("pageshow", run);
  };
}

/** A channel's subscribe callback: after the first join (the view has just loaded), each new join reloads, since the
 *  changes made while it was away were not sent. */
export function reloadOnRejoin(reload: () => void) {
  let joined = false;
  return (status: string) => {
    if (status !== "SUBSCRIBED") return;
    if (joined) reload();
    joined = true;
  };
}
