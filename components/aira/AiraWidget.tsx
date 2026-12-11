"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { AiraPublicConfig } from "@/lib/aira/server";

/**
 * The Aira launcher. Only this small button ships with the page; the chat panel's code is fetched the first time a
 * visitor opens it (or hovers/focuses the button), so the assistant never slows down the school's website.
 */
const loadPanel = () => import("./AiraPanel");
const AiraPanel = lazy(loadPanel);

export function AiraWidget({ config, launcher = "floating", initialOpen = false, initialScreen, autoAsk, inline = false }: {
  config: AiraPublicConfig; launcher?: "floating" | "none"; initialOpen?: boolean; initialScreen?: "welcome" | "chat" | "explore"; autoAsk?: string[];
  /** Embedded in a page (the admin preview) instead of floating; it stays open. */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const [mounted, setMounted] = useState(initialOpen);
  const [seen, setSeen] = useState(true);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this tab's storage once on mount
    try { setSeen(sessionStorage.getItem(`aira:seen:${config.tenantSlug}`) === "1"); } catch { /* storage may be blocked */ }
    // other parts of the page (the mobile "Ask" button, header links) open Aira with a custom event
    const onOpen = () => { setMounted(true); setOpen(true); };
    window.addEventListener("aira:open", onOpen);
    window.addEventListener("school-ai:open", onOpen); // the portal phone dock's "School AI" button
    return () => { window.removeEventListener("aira:open", onOpen); window.removeEventListener("school-ai:open", onOpen); };
  }, [config.tenantSlug]);

  const show = useCallback(() => {
    setMounted(true); setOpen(true); setSeen(true);
    try { sessionStorage.setItem(`aira:seen:${config.tenantSlug}`, "1"); } catch { /* ignore */ }
  }, [config.tenantSlug]);

  const root = `aira-root aira-t-${config.themeId} aira--${config.style} aira--${config.position} aira--size-${config.size} aira--r-${config.roundness} aira--motion-${config.motion}${config.dark ? " aira--dark" : ""}${inline ? " aira--inline" : ""}`;
  return (
    <div className={root} data-scope={config.scope}>
      {launcher === "floating" && !open ? (
        <button type="button" className="aira-launch" onClick={show} onPointerEnter={() => void loadPanel()} onFocus={() => void loadPanel()}
          aria-haspopup="dialog" aria-label={`Chat with ${config.name}, ${config.tagline}`}>
          <span className="aira-launch-ring" aria-hidden />
          <img src={config.avatar} alt="" width={44} height={44} className="aira-launch-avatar" />
          <span className="aira-launch-label">Ask {config.name}</span>
          {config.urgent.length && !seen ? <span className="aira-launch-badge" aria-label="Urgent notice">1</span> : null}
        </button>
      ) : null}
      {mounted ? (
        <Suspense fallback={<div className="aira-panel aira-panel--loading" role="status" aria-label="Opening chat"><span className="aira-dots"><i /><i /><i /></span></div>}>
          <AiraPanel config={config} open={open} onClose={() => { if (!inline) setOpen(false); }} initialScreen={initialScreen} autoAsk={autoAsk} />
        </Suspense>
      ) : null}
    </div>
  );
}

/** Opens Aira from anywhere on the page (for example the "Ask" button in the phone action bar). */
export function openAira() {
  window.dispatchEvent(new Event("aira:open"));
}
