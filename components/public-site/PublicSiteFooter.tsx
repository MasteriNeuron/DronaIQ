import Link from "next/link";
import type { PublicNavLink, PublicSchoolProfile } from "./types";

export interface PublicSiteFooterProps {
  profile: PublicSchoolProfile;
  navLinks: readonly PublicNavLink[];
}

function getMonogram(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0];
  const second = words[1];
  if (!first) {
    return "SC";
  }
  if (!second) {
    return first.slice(0, 2).toUpperCase();
  }
  return `${first[0] ?? ""}${second[0] ?? ""}`.toUpperCase();
}

export function PublicSiteFooter({ profile, navLinks }: PublicSiteFooterProps) {
  const locationText = [profile.campusCity, profile.campusState]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(", ");

  return (
    <footer className="bg-[#202B45] text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          {/* School Identity */}
          <div className="md:col-span-5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sm font-bold text-white">
                {getMonogram(profile.schoolName)}
              </span>
              <div>
                <p className="text-base font-bold text-white">{profile.schoolName}</p>
                {(profile.board?.trim() || locationText) && (
                  <p className="text-xs text-slate-400">
                    {[profile.board?.trim(), locationText].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            </div>

            {profile.tagline?.trim() && (
              <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
                {profile.tagline.trim()}
              </p>
            )}

            {(profile.affiliationNo?.trim() || profile.schoolCode?.trim()) && (
              <p className="mt-3 text-xs text-slate-400">
                {[
                  profile.affiliationNo?.trim()
                    ? `Affiliation No.: ${profile.affiliationNo.trim()}`
                    : null,
                  profile.schoolCode?.trim()
                    ? `School Code: ${profile.schoolCode.trim()}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>

          {/* Section Navigation */}
          <div className="md:col-span-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
              Campus Sections
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              {navLinks.map((item) => (
                <li key={item.id}>
                  <a href={item.href} className="transition hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
              <li>
                <Link href="/login" className="font-semibold text-white transition hover:text-[#58C8C4]">
                  Portal Sign In
                </Link>
              </li>
            </ul>
          </div>

          {/* Verified Contact Details */}
          <div className="md:col-span-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
              Campus Contact
            </h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              {profile.address?.trim() && (
                <div>
                  <dt className="sr-only">Address</dt>
                  <dd className="text-slate-300">{profile.address.trim()}</dd>
                </div>
              )}
              {profile.phone?.trim() && (
                <div>
                  <dt className="sr-only">Phone</dt>
                  <dd className="text-white">{profile.phone.trim()}</dd>
                </div>
              )}
              {profile.email?.trim() && (
                <div>
                  <dt className="sr-only">Email</dt>
                  <dd className="break-all text-slate-300">{profile.email.trim()}</dd>
                </div>
              )}
              {profile.admissionsOfficeHours?.trim() && (
                <div>
                  <dt className="sr-only">Admissions Hours</dt>
                  <dd className="text-xs text-slate-400">
                    Office Hours: {profile.admissionsOfficeHours.trim()}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-white/10 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
          <p>{profile.schoolName}</p>
          <p>Powered by DronaIQ</p>
        </div>
      </div>
    </footer>
  );
}
