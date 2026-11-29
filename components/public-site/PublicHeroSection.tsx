"use client";

import { useState } from "react";
import styles from "./aurora.module.css";
import type { PublicSchoolProfile } from "./types";

export interface PublicHeroSectionProps {
  profile: PublicSchoolProfile;
  onOpenChatbot?: () => void;
  showChatbotCta?: boolean;
}

interface HeroFactItem {
  label: string;
  value: string;
}

export function PublicHeroSection({
  profile,
  onOpenChatbot,
  showChatbotCta = false,
}: PublicHeroSectionProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const locationText = [profile.campusCity, profile.campusState]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(", ");

  const facts: HeroFactItem[] = [];
  if (profile.board?.trim()) {
    facts.push({ label: "Curriculum Board", value: profile.board.trim() });
  }
  if (profile.gradesOffered?.trim()) {
    facts.push({ label: "Grades Offered", value: profile.gradesOffered.trim() });
  }
  if (profile.academicSession?.trim()) {
    facts.push({ label: "Academic Session", value: profile.academicSession.trim() });
  }
  if (locationText) {
    facts.push({ label: "Campus Location", value: locationText });
  }
  if (profile.admissionsOfficeHours?.trim()) {
    facts.push({ label: "Admissions Office", value: profile.admissionsOfficeHours.trim() });
  }

  const showHeroImage = Boolean(profile.heroImageUrl?.trim()) && !heroImgFailed;

  const admissionsBadgeLabel = profile.academicSession?.trim()
    ? `Admissions Open · ${profile.academicSession.trim()}`
    : "Admissions Open";

  return (
    <section
      id="top"
      aria-labelledby="public-hero-heading"
      className={`${styles.heroBackdrop} relative overflow-hidden pt-28 pb-16 sm:pt-32 sm:pb-20 lg:pt-36 lg:pb-24`}
    >
      {/* Max 2 subtle drifting ambient orbs */}
      <div
        aria-hidden="true"
        className={`${styles.ambientOrbA} pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#947CE8]/20 blur-3xl`}
      />
      <div
        aria-hidden="true"
        className={`${styles.ambientOrbB} pointer-events-none absolute -right-24 top-16 h-96 w-96 rounded-full bg-[#58C8C4]/20 blur-3xl`}
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left editorial column */}
          <div className={`${styles.heroEnterPrimary} lg:col-span-7`}>
            <div className="flex flex-wrap items-center gap-2.5">
              {profile.admissionsOpen === true && (
                <span
                  className={`${styles.auroraWarmGradient} inline-flex items-center gap-2 rounded-full border border-[#FFB36F]/70 px-3.5 py-1 text-xs font-semibold tracking-wide text-[#202B45] shadow-sm`}
                >
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#29365F]" />
                  {admissionsBadgeLabel}
                </span>
              )}
              {profile.board?.trim() && (
                <span className="inline-flex items-center rounded-full border border-[#E7E9F2] bg-[#F2EEFF] px-3 py-1 text-xs font-semibold text-[#29365F]">
                  {profile.board.trim()}
                </span>
              )}
            </div>

            <h1
              id="public-hero-heading"
              className="mt-5 text-4xl font-bold tracking-tight text-[#202B45] sm:text-5xl lg:text-6xl lg:leading-[1.08]"
            >
              {profile.schoolName}
            </h1>

            {profile.tagline?.trim() && (
              <p className="mt-4 max-w-2xl text-lg font-medium leading-relaxed text-[#29365F] sm:text-xl">
                {profile.tagline.trim()}
              </p>
            )}

            {profile.description?.trim() && (
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#64748B]">
                {profile.description.trim()}
              </p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <a
                href="#admissions"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#29365F] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-[#29365F]/20 transition hover:bg-[#5867D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
              >
                <span>Submit Admission Inquiry</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-4 w-4"
                >
                  <path
                    fillRule="evenodd"
                    d="M3 10a.75.75 0 0 1 .75-.75h10.638l-3.96-3.96a.75.75 0 1 1 1.06-1.06l5.25 5.25a.75.75 0 0 1 0 1.06l-5.25 5.25a.75.75 0 1 1-1.06-1.06l3.96-3.96H3.75A.75.75 0 0 1 3 10Z"
                    clipRule="evenodd"
                  />
                </svg>
              </a>

              {showChatbotCta && onOpenChatbot && (
                <button
                  type="button"
                  onClick={onOpenChatbot}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E7E9F2] bg-white/85 px-5 py-3.5 text-sm font-semibold text-[#202B45] shadow-sm backdrop-blur-md transition hover:border-[#5867D9]/40 hover:bg-[#F2EEFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F2EEFF] text-xs font-bold text-[#5867D9]"
                  >
                    AI
                  </span>
                  <span>Ask {profile.schoolName} AI</span>
                </button>
              )}

              <a
                href="#notices"
                className="inline-flex items-center justify-center rounded-full px-4 py-3 text-sm font-semibold text-[#29365F] transition hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
              >
                Circulars &amp; Calendar
              </a>
            </div>
          </div>

          {/* Right visual / At-a-Glance glass column */}
          <div className={`${styles.heroEnterSecondary} lg:col-span-5`}>
            {showHeroImage ? (
              <div className="relative">
                <div className="overflow-hidden rounded-3xl border border-white/80 bg-white/75 p-2.5 shadow-xl shadow-[#29365F]/10 backdrop-blur-xl">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-[#F2EEFF]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={profile.heroImageUrl ?? ""}
                      alt={`${profile.schoolName} campus`}
                      className="h-full w-full object-cover"
                      onError={() => setHeroImgFailed(true)}
                    />
                  </div>
                  {facts.length > 0 && (
                    <div className="mt-3 grid grid-cols-2 gap-2.5 px-1 pb-1">
                      {facts.slice(0, 2).map((fact) => (
                        <div
                          key={fact.label}
                          className="rounded-xl border border-[#E7E9F2] bg-white/90 px-3.5 py-2.5"
                        >
                          <p className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                            {fact.label}
                          </p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-[#202B45]">
                            {fact.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-white/80 bg-white/75 p-6 shadow-xl shadow-[#29365F]/10 backdrop-blur-xl sm:p-7">
                <div className="flex items-center justify-between gap-3 border-b border-[#E7E9F2] pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#5867D9]">
                      Institution Profile
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-[#202B45]">
                      Campus At-a-Glance
                    </h2>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`${styles.auroraAquaGradient} inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#58C8C4]/40 text-sm font-bold text-[#202B45]`}
                  >
                    IN
                  </span>
                </div>

                {facts.length > 0 ? (
                  <dl className="mt-5 space-y-3.5">
                    {facts.map((fact) => (
                      <div
                        key={fact.label}
                        className="flex items-start justify-between gap-4 rounded-2xl border border-[#E7E9F2]/80 bg-white/90 px-4 py-3"
                      >
                        <dt className="text-xs font-medium text-[#64748B]">{fact.label}</dt>
                        <dd className="text-right text-sm font-semibold text-[#202B45]">
                          {fact.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-5 rounded-2xl border border-[#E7E9F2] bg-white/90 px-4 py-4 text-sm leading-relaxed text-[#64748B]">
                    Official school circulars, academic calendar events, and admissions inquiry
                    desk details are available below.
                  </p>
                )}

                {profile.phone?.trim() || profile.email?.trim() ? (
                  <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#E7E9F2] pt-4 text-xs font-medium text-[#64748B]">
                    {profile.phone?.trim() && <span>Tel: {profile.phone.trim()}</span>}
                    {profile.email?.trim() && <span>{profile.email.trim()}</span>}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
