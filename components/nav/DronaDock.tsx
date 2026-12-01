"use client";

import { Bot, LifeBuoy, LogOut, MoreHorizontal, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { signOutAllAction } from "@/app/(auth)/actions";
import { isCurrentHref } from "./current";
import styles from "./drona-dock.module.css";

export interface DockItem {
  href: string;
  label: string;
  Icon: LucideIcon;
}
export interface DockSheetItem {
  href: string;
  label: string;
  icon?: ReactNode;
  /** shown with a lock: the module is not switched on for this school */
  locked?: boolean;
}
export interface DockSheetGroup {
  title: string;
  items: readonly DockSheetItem[];
}

/**
 * The phone navigation of every DronaIQ workspace: one floating dock with four destinations and "More", in the home page colours.
 * "More" opens a sheet with the rest of the workspace, the workspace switcher, the school AI, help from Eklavya and sign out.
 * It shows below 1024px, where the desktop sidebar is hidden; it reserves its own space under the page, and it slides away while the
 * on-screen keyboard is open so it never covers the field being typed in. It decides nothing about access: callers pass real destinations.
 */
export function DronaDock({
  items,
  home,
  groups,
  title,
  subtitle,
  badge,
  slot,
  schoolAi = false,
}: {
  items: readonly DockItem[];
  /** the workspace home; it is current only on itself */
  home: string;
  groups: readonly DockSheetGroup[];
  /** the sheet header: the school, the signed-in person and their role */
  title?: string | null;
  subtitle?: string | null;
  badge?: string | null;
  /** extra content at the top of the sheet, such as the workspace switcher */
  slot?: ReactNode;
  /** true where this workspace has the school AI companion */
  schoolAi?: boolean;
}) {
  const pathname = usePathname() ?? "";
  // the sheet belongs to the page it was opened on, so any navigation closes it
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = (next: boolean) => setOpenPath(next ? pathname : null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [keyboard, setKeyboard] = useState(false);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const check = () => {
      const tag = document.activeElement?.tagName ?? "";
      setKeyboard(window.innerHeight - vv.height > 140 && /^(INPUT|TEXTAREA|SELECT)$/.test(tag));
    };
    vv.addEventListener("resize", check);
    document.addEventListener("focusout", check);
    return () => {
      vv.removeEventListener("resize", check);
      document.removeEventListener("focusout", check);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenPath(null);
        trigger.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const active = items.find((i) => isCurrentHref(pathname, i.href, home))?.href ?? null;
  const moreActive = !active && groups.some((g) => g.items.some((m) => isCurrentHref(pathname, m.href, home)));
  const close = () => setOpen(false);
  const fire = (name: string) => () => {
    close();
    window.dispatchEvent(new Event(name));
  };

  return (
    <>
      <div className={`${styles.spacer} ${styles.phoneOnly}`} aria-hidden="true" />
      {open ? <div className={`${styles.backdrop} ${styles.phoneOnly}`} aria-hidden="true" onClick={close} /> : null}
      {open ? (
        <div id="drona-dock-sheet" className={`${styles.sheet} ${styles.phoneOnly}`} role="group" aria-label="More destinations">
          <div className={styles.head}>
            <div className={styles.headText}>
              <div className={styles.brand}>
                Drona<span>IQ</span>
              </div>
              {title || subtitle ? <p className={styles.headSub}>{[title, subtitle].filter(Boolean).join(" · ")}</p> : null}
            </div>
            {badge ? <span className={styles.badge}>{badge}</span> : null}
          </div>
          {slot ? <div className={styles.slot}>{slot}</div> : null}
          {groups
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <div key={g.title} className={styles.group} role="group" aria-label={g.title}>
                <p className={styles.groupTitle}>{g.title}</p>
                {g.items.map((m) => {
                  const here = isCurrentHref(pathname, m.href, home);
                  return (
                    <Link key={`${g.title}:${m.href}`} href={m.href} className={here ? styles.sheetLinkOn : styles.sheetLink} aria-current={here ? "page" : undefined} onClick={close}>
                      {m.icon}
                      <span>{m.label}</span>
                      {m.locked ? <span className={styles.lock} aria-label="Available in Marketplace" title="Available in Marketplace">🔒</span> : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          <div className={styles.group} role="group" aria-label="Help and account">
            <p className={styles.groupTitle}>Help &amp; account</p>
            {schoolAi ? (
              <button type="button" className={styles.sheetLink} onClick={fire("school-ai:open")}>
                <Bot size={18} aria-hidden="true" />
                <span>Ask the school AI</span>
              </button>
            ) : null}
            <button type="button" className={styles.sheetLink} onClick={fire("eklavya:open")}>
              <LifeBuoy size={18} aria-hidden="true" />
              <span>Help &amp; support · Eklavya</span>
            </button>
            <form action={signOutAllAction}>
              <button type="submit" className={`${styles.sheetLink} ${styles.signOut}`}>
                <LogOut size={18} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}
      <nav className={`${styles.dock} ${styles.phoneOnly} ${keyboard ? styles.away : ""}`} aria-label="Primary" inert={keyboard ? true : undefined}>
        <ul className={styles.list}>
          {items.map(({ href, label, Icon }) => {
            const here = active === href;
            return (
              <li key={href}>
                <Link href={href} className={here ? styles.itemOn : styles.item} aria-current={here ? "page" : undefined}>
                  <span className={styles.ic}>
                    <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <span>{label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button ref={trigger} type="button" className={moreActive || open ? styles.itemOn : styles.item} aria-expanded={open} aria-controls="drona-dock-sheet" onClick={() => setOpen(!open)}>
              <span className={styles.ic}>
                <MoreHorizontal size={22} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}
