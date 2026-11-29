"use client";

import { useState } from "react";
import type { InstitutionMeta } from "./types";

export interface SchoolLetterheadProps extends InstitutionMeta {
  /** Compact spacing variant for dual-copy receipts or payslips. */
  compact?: boolean;
  className?: string;
}

/**
 * Reusable Indian institutional letterhead rendered with clean WellCare-inspired blue-and-white structure.
 * Omits any absent metadata cleanly and handles missing or broken logo URLs gracefully.
 */
export function SchoolLetterhead({
  schoolName,
  affiliationNo,
  schoolCode,
  address,
  phone,
  email,
  website,
  logoUrl,
  compact = false,
  className = "",
}: SchoolLetterheadProps) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const showLogo = Boolean(logoUrl?.trim()) && failedLogoUrl !== logoUrl;

  const affiliationChips: string[] = [];
  if (affiliationNo?.trim()) affiliationChips.push(`Affiliation No: ${affiliationNo.trim()}`);
  if (schoolCode?.trim()) affiliationChips.push(`School Code: ${schoolCode.trim()}`);

  const contactItems: string[] = [];
  if (phone?.trim()) contactItems.push(`Ph: ${phone.trim()}`);
  if (email?.trim()) contactItems.push(email.trim());
  if (website?.trim()) contactItems.push(website.trim());

  const hasContent =
    Boolean(schoolName?.trim()) ||
    showLogo ||
    Boolean(address?.trim()) ||
    affiliationChips.length > 0 ||
    contactItems.length > 0;

  if (!hasContent) {
    return null;
  }

  return (
    <header
      className={`border-b-2 border-[#1648C7] ${compact ? "pb-3" : "pb-4"} ${className}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          {showLogo && logoUrl ? (
            <div
              className={`shrink-0 overflow-hidden rounded-lg border border-[#CBD5E1] bg-white p-1 ${
                compact ? "h-12 w-12" : "h-16 w-16"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoUrl}
                alt={schoolName?.trim() ? `${schoolName.trim()} crest` : "Institution crest"}
                onError={() => setFailedLogoUrl(logoUrl)}
                className="h-full w-full object-contain"
              />
            </div>
          ) : null}

          <div className="min-w-0">
            {schoolName?.trim() ? (
              <h1
                className={`font-sans font-bold tracking-tight text-[#14283F] ${
                  compact ? "text-base sm:text-lg" : "text-lg sm:text-2xl"
                }`}
              >
                {schoolName.trim()}
              </h1>
            ) : null}

            {address?.trim() ? (
              <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">{address.trim()}</p>
            ) : null}

            {contactItems.length > 0 ? (
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                {contactItems.join(" · ")}
              </p>
            ) : null}
          </div>
        </div>

        {affiliationChips.length > 0 ? (
          <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
            {affiliationChips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center rounded-md border border-[#DDF0F7] bg-[#EAF4FC] px-2.5 py-0.5 text-[11px] font-semibold text-[#14283F] tabular-nums"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}
