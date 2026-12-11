"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/marketing/MLink";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  Sunrise,
} from "lucide-react";
import { Lotus } from "@/components/marketing/HeritageArt";
import { QUOTES } from "@/lib/marketing/catalog";
import { PHILOSOPHY_NAV, PLATFORM_CORE, PLATFORM_WORKSPACES, RESOURCES_NAV, SOLUTIONS_NAV, WEBSITES_NAV, type NavItem } from "@/lib/marketing/nav-data";
import styles from "./MarketingMegaNav.module.css";

type MenuKind = "platform" | "solutions" | "websites" | "philosophy" | "resources";

const THEME_SWATCHES = [
  "evergreen-heritage",
  "royal-oxford",
  "gurukul-terracotta",
  "linear-slate",
  "scholar-burgundy",
];

function MenuLinks({
  items,
  cols,
  onNavigate,
}: {
  items: NavItem[];
  cols?: boolean;
  onNavigate: () => void;
}) {
  return (
    <ul className={`grid gap-1 ${cols ? "sm:grid-cols-2" : ""}`}>
      {items.map(({ href, label, desc, icon: Icon, badge }) => (
        <li key={href}>
          <Link
            href={href}
            onClick={onNavigate}
            className="group flex items-start gap-3 rounded-xl p-2.5 transition-colors hover:bg-dq-sand/55 focus-visible:bg-dq-sand/55 focus-visible:outline-none"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-dq-navy text-dq-gold-soft">
              <Icon className="h-[17px] w-[17px]" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[14px] font-semibold text-dq-navy decoration-dq-saffron underline-offset-4 group-hover:underline">
                {label}
                {badge ? (
                  <span className="rounded-full bg-dq-saffron/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-dq-saffron-hover">
                    {badge}
                  </span>
                ) : null}
              </span>
              <span className="block text-[12.5px] leading-snug text-dq-charcoal/70">{desc}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function FeatureCard({ kind, onNavigate }: { kind: MenuKind; onNavigate: () => void }) {
  const base = "relative flex flex-col justify-between overflow-hidden rounded-2xl bg-dq-navy p-5 text-white";

  if (kind === "platform") {
    return (
      <div className={base}>
        <div>
          <p className="dq-eyebrow text-dq-gold-soft">Principal Command</p>
          <p className="font-brand mt-2 text-lg font-bold">Morning pulse + early warnings</p>
          <div className="dq-chat-bg mt-3 rounded-xl p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-dq-navy">
              <Sunrise className="h-3.5 w-3.5 text-dq-saffron-hover" />
              Command · 9:00 AM
              <span className="ml-auto text-[10px] font-medium text-dq-charcoal/70">Sample</span>
            </p>
            <div className="dq-bubble space-y-1 p-2.5 text-[11.5px] leading-snug text-dq-charcoal">
              <p>Attendance 94.2% · Class VII-B flagged.</p>
              <p>₹1.8L collected via UPI yesterday.</p>
              <p>Fire safety cert expires in 7 days.</p>
            </div>
          </div>
        </div>
        <Link
          href="/platform/principal-command-centre"
          onClick={onNavigate}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-gold-soft hover:underline"
        >
          Open Principal Command
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  if (kind === "solutions") {
    return (
      <div className={base}>
        <div>
          <p className="dq-eyebrow text-dq-gold-soft">Role-scoped OS</p>
          <p className="dq-serif mt-2 text-3xl leading-tight">One ledger. Every seat clear.</p>
          <p className="mt-2 text-[13px] text-white/75">
            Principals, teachers, parents, students and accounts work from shared live records — never conflicting spreadsheets.
          </p>
        </div>
        <Link
          href="/resources/product-tour"
          onClick={onNavigate}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-gold-soft hover:underline"
        >
          See all role workspaces
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  if (kind === "websites") {
    return (
      <div className={base}>
        <div>
          <p className="dq-eyebrow text-dq-gold-soft">12 layouts, 147 palettes</p>
          <ul className="mt-3 grid grid-cols-5 gap-1.5">
            {THEME_SWATCHES.map((id) => (
              <li key={id} data-theme={id} className="overflow-hidden rounded-md border border-white/20">
                <span className="block h-6 bg-primary" />
                <span className="flex h-5">
                  <span className="flex-1 bg-accent" />
                  <span className="flex-1 bg-secondary" />
                  <span className="flex-1 bg-tint" />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] text-white/75">
            Moving photo heroes, Hindi and English, CBSE disclosure built in. Change the design any time; your content stays.
          </p>
        </div>
        <Link
          href="/demo"
          onClick={onNavigate}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-gold-soft hover:underline"
        >
          Try the live demo school
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  if (kind === "philosophy") {
    return (
      <div className={base}>
        <Lotus className="absolute -right-6 -top-6 h-28 w-28 text-dq-saffron/30" />
        <div>
          <p className="dq-eyebrow text-dq-gold-soft">Our philosophy</p>
          <p lang="sa" className="dq-sanskrit mt-3 text-2xl leading-snug text-dq-gold-soft">
            {QUOTES.vimuktaye.sa}
          </p>
          <p className="dq-serif-i mt-2 text-xl text-white/85">{QUOTES.vimuktaye.en}</p>
        </div>
        <Link
          href="/philosophy/indian-educational-heritage"
          onClick={onNavigate}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-gold-soft hover:underline"
        >
          Read more
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className={base}>
      <div>
        <p className="dq-eyebrow text-dq-gold-soft">Self-assessment</p>
        <p className="font-brand mt-2 text-lg font-bold">Is your school DPDP ready?</p>
        <p className="mt-2 text-[13px] text-white/75">
          A two-minute institutional readiness check in English or Hindi.
        </p>
        <ul className="mt-3 space-y-1.5 text-[13px] text-white/85">
          {["Photo & media consent", "Disclosure currency", "Notice & retention logs"].map((x) => (
            <li key={x} className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-dq-gold-soft" />
              {x}
            </li>
          ))}
        </ul>
      </div>
      <Link
        href="/dpdp-readiness-check"
        onClick={onNavigate}
        className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-gold-soft hover:underline"
      >
        Take the check
        <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

const MENUS: {
  kind: MenuKind;
  label: string;
  align: "platform" | "left" | "right";
}[] = [
  { kind: "platform", label: "Platform", align: "platform" },
  { kind: "solutions", label: "Solutions", align: "left" },
  { kind: "websites", label: "School Websites", align: "left" },
  { kind: "philosophy", label: "Our Philosophy", align: "right" },
  { kind: "resources", label: "Resources", align: "right" },
];

export function MarketingMegaNav() {
  const [openState, setOpenState] = useState<{ menu: MenuKind; path: string } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Partial<Record<MenuKind, HTMLButtonElement | null>>>({});
  const pathname = usePathname();

  const openMenu = openState && openState.path === pathname ? openState.menu : null;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeImmediately = useCallback(() => {
    clearCloseTimer();
    setOpenState(null);
  }, [clearCloseTimer]);

  const openWithCancel = useCallback(
    (kind: MenuKind) => {
      clearCloseTimer();
      setOpenState({ menu: kind, path: pathname });
    },
    [clearCloseTimer, pathname],
  );

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenState(null);
      closeTimerRef.current = null;
    }, 150);
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!openMenu) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        closeImmediately();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        const active = openMenu;
        closeImmediately();
        triggerRefs.current[active]?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu, closeImmediately]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  return (
    <nav ref={navRef} aria-label="Primary" className="hidden items-center xl:flex">
      {MENUS.map(({ kind, label, align }) => {
        const isOpen = openMenu === kind;
        const panelPositionClass =
          align === "platform"
            ? "-left-10 w-[min(63rem,calc(100vw-13rem))]"
            : align === "right"
              ? "right-0 w-[min(45rem,calc(100vw-2.5rem))]"
              : "left-0 w-[min(46rem,calc(100vw-2.5rem))]";

        return (
          <div
            key={kind}
            className="relative"
            onPointerEnter={() => openWithCancel(kind)}
            onPointerLeave={scheduleClose}
          >
            <button
              ref={(el) => {
                triggerRefs.current[kind] = el;
              }}
              type="button"
              aria-expanded={isOpen}
              aria-controls={`dq-mega-${kind}`}
              onClick={() => {
                clearCloseTimer();
                setOpenState((prev) =>
                  prev && prev.path === pathname && prev.menu === kind ? null : { menu: kind, path: pathname },
                );
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dq-navy ${
                isOpen ? "text-dq-saffron-hover" : "text-dq-navy hover:text-dq-saffron-hover"
              }`}
            >
              {label}
              <ChevronDown
                className={`h-4 w-4 ${styles.chevron} ${isOpen ? styles.chevronOpen : ""}`}
                aria-hidden="true"
              />
            </button>

            {isOpen ? (
              <div
                id={`dq-mega-${kind}`}
                role="region"
                aria-label={`${label} menu`}
                className={`absolute top-full z-50 pt-2.5 ${panelPositionClass} ${styles.panel} ${styles.panelOpen}`}
              >
                <div className="dq-glass-light rounded-2xl p-5 shadow-2xl">
                  {kind === "platform" ? (
                    <div className="grid gap-6 lg:grid-cols-[1.65fr_1fr]">
                      <div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <p className="px-2.5 text-[11px] font-bold uppercase tracking-[0.12em] text-dq-charcoal/70">
                              Portals &amp; Intelligence
                            </p>
                            <div className="mt-1.5">
                              <MenuLinks items={PLATFORM_WORKSPACES} onNavigate={closeImmediately} />
                            </div>
                          </div>
                          <div>
                            <p className="px-2.5 text-[11px] font-bold uppercase tracking-[0.12em] text-dq-charcoal/70">
                              Core OS &amp; Finance
                            </p>
                            <div className="mt-1.5">
                              <MenuLinks items={PLATFORM_CORE} onNavigate={closeImmediately} />
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-dq-navy/10 px-2.5 pt-3 text-sm font-semibold text-dq-navy">
                          <Link
                            href="/platform"
                            onClick={closeImmediately}
                            className="inline-flex items-center gap-1.5 hover:underline"
                          >
                            All modules
                            <ArrowRight className="h-4 w-4 text-dq-saffron-hover" />
                          </Link>
                          <Link
                            href="/platform/report-cards"
                            onClick={closeImmediately}
                            className="inline-flex items-center gap-1.5 hover:underline"
                          >
                            <FileText className="h-4 w-4 text-dq-saffron-hover" />
                            A4 Print templates
                          </Link>
                          <Link
                            href="/integrations"
                            onClick={closeImmediately}
                            className="inline-flex items-center gap-1.5 hover:underline"
                          >
                            Integrations marketplace
                            <ArrowRight className="h-4 w-4 text-dq-saffron-hover" />
                          </Link>
                        </div>
                      </div>
                      <FeatureCard kind="platform" onNavigate={closeImmediately} />
                    </div>
                  ) : (
                    <div className="grid gap-5 md:grid-cols-[1.35fr_1fr]">
                      <MenuLinks
                        items={
                          kind === "solutions"
                            ? SOLUTIONS_NAV
                            : kind === "websites"
                              ? WEBSITES_NAV
                              : kind === "philosophy"
                                ? PHILOSOPHY_NAV
                                : RESOURCES_NAV
                        }
                        cols={kind === "resources" || kind === "solutions"}
                        onNavigate={closeImmediately}
                      />
                      <FeatureCard kind={kind} onNavigate={closeImmediately} />
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}

      <Link
        href="/pricing"
        className="rounded-lg px-3 py-2 text-[15px] font-semibold text-dq-navy transition-colors hover:text-dq-saffron-hover"
      >
        Pricing
      </Link>
    </nav>
  );
}
