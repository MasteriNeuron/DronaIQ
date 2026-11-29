"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import type { PublicNavLink } from "./types";

export interface PublicSiteHeaderProps {
  schoolName?: string | null;
  board?: string | null;
  affiliationNo?: string | null;
  logoUrl?: string | null;
  navLinks: readonly PublicNavLink[];
  admissionsCtaLabel?: string;
}

function deriveMonogram(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return "DQ";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0]!}${words[1]![0]!}`.toUpperCase();
}

/**
 * Sticky translucent glass navbar displaying dynamic anchor links solely for rendered sections.
 */
export function PublicSiteHeader({
  schoolName,
  board,
  affiliationNo,
  logoUrl,
  navLinks,
  admissionsCtaLabel = "Apply / Inquire",
}: PublicSiteHeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);

  const displayName = schoolName?.trim() || "School Portal";
  const showLogo = Boolean(logoUrl?.trim()) && failedLogoUrl !== logoUrl;

  const subMeta = [board?.trim(), affiliationNo?.trim() ? `Aff. ${affiliationNo.trim()}` : null]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMobileOpen(false); menuButtonRef.current?.focus(); } // hand focus back to the button that opened the menu
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-all duration-200 motion-reduce:transition-none ${
        scrolled
          ? "border-[#E7E9F2] bg-white/85 shadow-sm backdrop-blur-xl"
          : "border-white/70 bg-white/75 backdrop-blur-xl"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* School Crest & Title */}
        <Link href="#top" className="flex min-w-0 items-center gap-3">
          {showLogo && logoUrl ? (
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[#E7E9F2] bg-white p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoUrl}
                alt={`${displayName} crest`}
                onError={() => setFailedLogoUrl(logoUrl)}
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#29365F] via-[#5867D9] to-[#947CE8] font-sans text-xs font-bold text-white shadow-xs"
            >
              {deriveMonogram(displayName)}
            </div>
          )}

          <div className="min-w-0">
            <p className="truncate font-sans text-sm font-bold tracking-tight text-[#202B45] sm:text-base">
              {displayName}
            </p>
            {subMeta ? (
              <p className="truncate text-[11px] font-medium text-[#64748B]">{subMeta}</p>
            ) : null}
          </div>
        </Link>

        {/* Desktop Dynamic Anchor Nav */}
        {navLinks.length > 0 ? (
          <nav aria-label="Primary school navigation" className="hidden items-center gap-6 lg:flex">
            {navLinks.map((link) => (
              <a
                key={link.id}
                href={link.href}
                className="text-xs font-semibold text-[#202B45] transition-colors hover:text-[#5867D9]"
              >
                {link.label}
              </a>
            ))}
          </nav>
        ) : null}

        {/* Right Actions */}
        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          <Link
            href="/login"
            className="rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition-colors hover:border-[#5867D9] hover:text-[#5867D9]"
          >
            Portal Sign In
          </Link>
          <a
            href="#admissions"
            className="rounded-xl bg-[#5867D9] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#29365F]"
          >
            {admissionsCtaLabel}
          </a>
        </div>

        {/* Mobile Menu Trigger */}
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
          className="inline-flex items-center justify-center rounded-xl border border-[#E7E9F2] bg-white p-2 text-[#202B45] lg:hidden"
        >
          {mobileOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div
          role="dialog"
          aria-label="Mobile school navigation"
          className="border-t border-[#E7E9F2] bg-white px-4 py-4 shadow-lg lg:hidden"
        >
          <nav aria-label="Mobile section links" className="space-y-1.5">
            {navLinks.map((link) => (
              <a
                key={link.id}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-[#202B45] hover:bg-[#F7F8FC] hover:text-[#5867D9]"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[#E7E9F2] pt-4">
            <Link
              href="/login"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl border border-[#E7E9F2] bg-white px-3 py-2.5 text-center text-xs font-semibold text-[#202B45]"
            >
              Portal Sign In
            </Link>
            <a
              href="#admissions"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl bg-[#5867D9] px-3 py-2.5 text-center text-xs font-semibold text-white"
            >
              {admissionsCtaLabel}
            </a>
          </div>
        </div>
      ) : null}
    </header>
  );
}
