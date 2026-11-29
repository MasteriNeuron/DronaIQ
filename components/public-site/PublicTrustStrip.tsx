import type { PublicSchoolProfile } from "./types";

export interface PublicTrustStripProps {
  profile: PublicSchoolProfile;
}

interface TrustItem {
  label: string;
  value: string;
}

export function PublicTrustStrip({ profile }: PublicTrustStripProps) {
  const locationValue = [profile.campusCity, profile.campusState]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(", ");

  const items: TrustItem[] = [];

  if (profile.board?.trim()) {
    items.push({ label: "Affiliation Board", value: profile.board.trim() });
  }
  if (profile.affiliationNo?.trim()) {
    items.push({ label: "Affiliation No.", value: profile.affiliationNo.trim() });
  }
  if (profile.schoolCode?.trim()) {
    items.push({ label: "School Code", value: profile.schoolCode.trim() });
  }
  if (profile.gradesOffered?.trim()) {
    items.push({ label: "Grades Offered", value: profile.gradesOffered.trim() });
  }
  if (profile.academicSession?.trim()) {
    items.push({ label: "Academic Session", value: profile.academicSession.trim() });
  }
  if (locationValue) {
    items.push({ label: "Campus Location", value: locationValue });
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Institutional credentials"
      className="relative z-10 -mt-7 px-4 sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-7xl">
        <div className="rounded-3xl border border-white/80 bg-white/80 p-4 shadow-lg shadow-[#29365F]/8 backdrop-blur-xl sm:p-5">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {items.map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-[#E7E9F2] bg-white/90 px-3.5 py-2.5"
              >
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  {item.label}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#202B45] break-words">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
