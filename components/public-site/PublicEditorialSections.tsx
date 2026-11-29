"use client";

import { useState } from "react";
import styles from "./aurora.module.css";
import type {
  PublicAcademicsSectionData,
  PublicActivitiesSectionData,
  PublicFacilitiesSectionData,
  PublicLeadershipProfile,
} from "./types";

/* ── Section 4: Academic Excellence & Curriculum ─────────────────────────── */

export interface PublicAcademicsSectionProps {
  data?: PublicAcademicsSectionData | null;
}

export function PublicAcademicsSection({ data }: PublicAcademicsSectionProps) {
  if (!data) {
    return null;
  }

  const summary = data.summary.trim();
  const pillars = data.pillars;
  if (!summary && pillars.length === 0) {
    return null;
  }

  return (
    <section
      id="academics"
      aria-labelledby="public-academics-heading"
      className="bg-[#F7F8FC] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
              Academics &amp; Curriculum
            </p>
            <h2
              id="public-academics-heading"
              className="mt-2.5 text-3xl font-bold tracking-tight text-[#202B45] sm:text-4xl"
            >
              {data.heading?.trim() || "Academic Framework"}
            </h2>
            {summary && (
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#64748B]">
                {summary}
              </p>
            )}
          </div>

          {data.gradeBands && data.gradeBands.length > 0 && (
            <div className="lg:col-span-5 lg:flex lg:justify-end">
              <div className="flex flex-wrap gap-2">
                {data.gradeBands.map((band) => (
                  <span
                    key={band}
                    className="inline-flex items-center rounded-full border border-[#E7E9F2] bg-[#F2EEFF] px-3.5 py-1.5 text-xs font-semibold text-[#202B45]"
                  >
                    {band}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {pillars.length > 0 && (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {pillars.map((pillar, index) => (
              <article
                key={`${pillar.title}-${index}`}
                className={`${styles.hoverLift} flex flex-col justify-between rounded-3xl border border-[#E7E9F2] bg-white p-6 shadow-sm`}
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F2EEFF] text-xs font-bold text-[#202B45]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {pillar.badge?.trim() && (
                      <span className="inline-flex items-center rounded-full border border-[#58C8C4]/45 bg-[#58C8C4]/20 px-3 py-1 text-[11px] font-semibold text-[#202B45]">
                        {pillar.badge.trim()}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-5 text-lg font-bold text-[#202B45]">{pillar.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#64748B]">
                    {pillar.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ── Section 5: Campus & Facilities Showcase ─────────────────────────────── */

export interface PublicFacilitiesSectionProps {
  data?: PublicFacilitiesSectionData | null;
}

export function PublicFacilitiesSection({ data }: PublicFacilitiesSectionProps) {
  const [featuredFailed, setFeaturedFailed] = useState(false);
  const [failedItemIndexes, setFailedItemIndexes] = useState<Record<number, boolean>>({});

  if (!data || data.items.length === 0) {
    return null;
  }

  const showFeaturedImage = Boolean(data.featuredImageUrl?.trim()) && !featuredFailed;

  return (
    <section
      id="facilities"
      aria-labelledby="public-facilities-heading"
      className="bg-white py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
            Campus Infrastructure
          </p>
          <h2
            id="public-facilities-heading"
            className="mt-2.5 text-3xl font-bold tracking-tight text-[#202B45] sm:text-4xl"
          >
            {data.heading?.trim() || "Learning Spaces & Facilities"}
          </h2>
          {data.summary?.trim() && (
            <p className="mt-4 text-base leading-relaxed text-[#64748B]">
              {data.summary.trim()}
            </p>
          )}
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-12">
          {showFeaturedImage && (
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-[#E7E9F2] bg-[#F7F8FC] p-2.5 shadow-sm">
                <div className="aspect-[4/3] overflow-hidden rounded-2xl bg-[#F2EEFF]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={data.featuredImageUrl ?? ""}
                    alt={data.heading?.trim() || "School campus facilities"}
                    className="h-full w-full object-cover"
                    onError={() => setFeaturedFailed(true)}
                  />
                </div>
              </div>
            </div>
          )}

          <div className={showFeaturedImage ? "lg:col-span-7" : "lg:col-span-12"}>
            <div
              className={`grid gap-5 sm:grid-cols-2 ${showFeaturedImage ? "" : "lg:grid-cols-3"}`}
            >
              {data.items.map((item, index) => {
                const showItemImage = Boolean(item.imageUrl?.trim()) && !failedItemIndexes[index];
                return (
                  <article
                    key={`${item.name}-${index}`}
                    className={`${styles.hoverLift} overflow-hidden rounded-3xl border border-[#E7E9F2] bg-[#F7F8FC] p-5`}
                  >
                    {showItemImage && (
                      <div className="mb-4 aspect-[16/9] overflow-hidden rounded-2xl bg-[#F2EEFF]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.imageUrl ?? ""}
                          alt={item.name}
                          className="h-full w-full object-cover"
                          onError={() =>
                            setFailedItemIndexes((prev) => ({ ...prev, [index]: true }))
                          }
                        />
                      </div>
                    )}
                    {item.category?.trim() && (
                      <span className="inline-flex items-center rounded-full border border-[#F3D77C]/60 bg-[#F3D77C]/35 px-3 py-0.5 text-[11px] font-semibold text-[#202B45]">
                        {item.category.trim()}
                      </span>
                    )}
                    <h3 className="mt-3 text-base font-bold text-[#202B45]">{item.name}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
                      {item.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Section 6: Student Life, Sports & Co-Curriculars ────────────────────── */

export interface PublicActivitiesSectionProps {
  data?: PublicActivitiesSectionData | null;
}

export function PublicActivitiesSection({ data }: PublicActivitiesSectionProps) {
  if (!data || data.items.length === 0) {
    return null;
  }

  return (
    <section
      id="activities"
      aria-labelledby="public-activities-heading"
      className="relative overflow-hidden bg-[#202B45] py-16 text-white sm:py-20 lg:py-24"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 right-0 h-80 w-80 rounded-full bg-[#5867D9]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-0 h-72 w-72 rounded-full bg-[#947CE8]/20 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#58C8C4]">
            Student Life &amp; Beyond
          </p>
          <h2
            id="public-activities-heading"
            className="mt-2.5 text-3xl font-bold tracking-tight text-white sm:text-4xl"
          >
            {data.heading?.trim() || "Sports, Arts & Co-Curriculars"}
          </h2>
          {data.summary?.trim() && (
            <p className="mt-4 text-base leading-relaxed text-slate-300">
              {data.summary.trim()}
            </p>
          )}
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map((item, index) => (
            <article
              key={`${item.title}-${index}`}
              className={`${styles.hoverLift} rounded-3xl border border-white/15 bg-white/5 p-6 backdrop-blur-md`}
            >
              {item.category?.trim() && (
                <span className="inline-flex items-center rounded-full bg-[#F2EEFF] px-3 py-0.5 text-[11px] font-semibold text-[#202B45]">
                  {item.category.trim()}
                </span>
              )}
              <h3 className="mt-3.5 text-lg font-bold text-white">{item.title}</h3>
              {item.description?.trim() && (
                <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
                  {item.description.trim()}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Section 9: Leadership / Principal's Message ─────────────────────────── */

export interface PublicLeadershipSectionProps {
  leadership?: PublicLeadershipProfile | null;
}

export function PublicLeadershipSection({ leadership }: PublicLeadershipSectionProps) {
  const [portraitFailed, setPortraitFailed] = useState(false);

  if (!leadership || !leadership.quote.trim() || !leadership.leaderName.trim()) {
    return null;
  }

  const showPortrait = Boolean(leadership.portraitUrl?.trim()) && !portraitFailed;
  const initials = leadership.leaderName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <section
      id="leadership"
      aria-labelledby="public-leadership-heading"
      className="bg-white py-16 sm:py-20"
    >
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#E7E9F2] bg-[#F7F8FC] p-7 sm:p-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
            <div className="shrink-0">
              {showPortrait ? (
                <div className="h-24 w-24 overflow-hidden rounded-3xl border border-white bg-[#F2EEFF] shadow-md sm:h-28 sm:w-28">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={leadership.portraitUrl ?? ""}
                    alt={leadership.leaderName}
                    className="h-full w-full object-cover"
                    onError={() => setPortraitFailed(true)}
                  />
                </div>
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-[#29365F] text-xl font-bold text-white shadow-md sm:h-24 sm:w-24">
                  {initials || "PR"}
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
                {leadership.messageTitle?.trim() || "From the Principal's Desk"}
              </p>
              <h2 id="public-leadership-heading" className="sr-only">
                {leadership.messageTitle?.trim() || "Leadership Message"}
              </h2>
              <blockquote className="mt-3 text-lg font-medium leading-relaxed text-[#202B45] sm:text-xl">
                &ldquo;{leadership.quote.trim()}&rdquo;
              </blockquote>
              <div className="mt-4">
                <p className="text-sm font-bold text-[#202B45]">{leadership.leaderName.trim()}</p>
                <p className="text-xs font-medium text-[#64748B]">
                  {leadership.designation.trim()}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
