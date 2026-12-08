"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AVATAR_SRC, EKLAVYA_NAME, eklavyaHiddenOn, eklavyaInDock, launcherOffset } from "@/lib/eklavya/config";

/**
 * The only part of Eklavya that loads with a page: a small floating button. The chat window is downloaded the first
 * time someone opens it, so Eklavya adds almost nothing to a page's weight. Any page can open it with
 * window.dispatchEvent(new Event("eklavya:open")) (see OpenEklavyaButton).
 */
const EklavyaWindow = dynamic(() => import("./EklavyaWindow"), { ssr: false });
const preload = () => void import("./EklavyaWindow");
const NUDGE_KEY = "eklavya-nudged";

export default function EklavyaLauncher() {
  const path = usePathname() ?? "/";
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [nudge, setNudge] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (window.matchMedia("(min-width: 900px)").matches && !sessionStorage.getItem(NUDGE_KEY)) {
        timer = setTimeout(() => { setNudge(true); try { sessionStorage.setItem(NUDGE_KEY, "1"); } catch { /* storage can be blocked */ } }, 12000);
      }
    } catch { /* storage can be blocked */ }
    return () => clearTimeout(timer);
  }, []);

  const openIt = useCallback(() => { setNudge(false); setMounted(true); setOpen(true); }, []);
  useEffect(() => {
    window.addEventListener("eklavya:open", openIt);
    return () => window.removeEventListener("eklavya:open", openIt);
  }, [openIt]);

  if (eklavyaHiddenOn(path)) return null;
  // on a phone the sign-in and sign-up forms fill the screen: the launcher would cover a field, so it shows from tablet width up
  const formPage = /^\/(login|signup|forgot-password|reset-password|invite)(\/|$)/.test(path);

  return (
    <>
      {mounted && <EklavyaWindow open={open} path={path} onMinimize={() => setOpen(false)} onClose={() => { setOpen(false); setMounted(false); }} />}
      <div className={`fixed right-4 z-50 flex-col items-end gap-2 print:hidden ${eklavyaInDock(path) ? "hidden lg:flex" : formPage ? "hidden sm:flex" : "flex"} ${launcherOffset(path)} ${open ? "pointer-events-none opacity-0" : ""}`}>
        {nudge && !open && (
          <div role="status" className="flex items-center gap-2 rounded-2xl border border-dq-line bg-white px-3.5 py-2 text-sm font-medium text-dq-navy shadow-lg">
            <span>Questions about DronaIQ? Ask {EKLAVYA_NAME} 👋</span>
            <button type="button" aria-label="Dismiss" onClick={() => setNudge(false)} className="grid h-6 w-6 place-items-center rounded-full text-dq-navy/60 hover:bg-dq-navy/5">×</button>
          </div>
        )}
        <button
          type="button"
          onClick={openIt}
          onPointerEnter={preload}
          onFocus={preload}
          onTouchStart={preload}
          aria-label={`Open ${EKLAVYA_NAME}, DronaIQ support chat`}
          aria-expanded={open}
          className="group flex items-center gap-2 rounded-full border border-white/70 bg-white p-1 shadow-[0_12px_30px_-10px_rgba(27,43,107,0.45)] ring-1 ring-dq-line transition hover:-translate-y-0.5 sm:py-1.5 sm:pl-1.5 sm:pr-4"
        >
          <span className="relative">
            <Image src={AVATAR_SRC} alt="" width={44} height={44} className="h-11 w-11 rounded-full" />
            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" aria-hidden />
          </span>
          <span className="hidden text-left leading-tight sm:block">
            <span className="block text-[13.5px] font-bold text-dq-navy">Ask {EKLAVYA_NAME}</span>
            <span className="hidden text-[11px] text-dq-charcoal/70 sm:block">Support · Sales · Help</span>
          </span>
        </button>
      </div>
    </>
  );
}
