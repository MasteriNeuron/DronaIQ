"use client";

import { LibraryFrame } from "./LibraryFrame";
import { visibleSections } from "./nav";
import type { Caps } from "./types";
import { AcquisitionsScreen } from "./screens/AcquisitionsScreen";
import { AuditScreen } from "./screens/AuditScreen";
import { CatalogueScreen } from "./screens/CatalogueScreen";
import { CirculationScreen } from "./screens/CirculationScreen";
import { DigitalScreen } from "./screens/DigitalScreen";
import { FinesScreen } from "./screens/FinesScreen";
import { LibraryDashboard } from "./screens/LibraryDashboard";
import { MembersScreen } from "./screens/MembersScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { ReservationsScreen } from "./screens/ReservationsScreen";

/** One section of the principal-portal library. A section the person's permissions do not include shows a plain message rather than a broken screen. */
export function LibraryScreen({ slug, caps }: { slug: string; caps: Caps }) {
  const allowed = visibleSections(caps).some((s) => s.slug === slug);
  return (
    <LibraryFrame current={slug} caps={caps}>
      {!allowed ? <p className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-sm text-[#475569]" role="alert">Your account does not include this part of the library.</p> : <Body slug={slug} caps={caps} />}
    </LibraryFrame>
  );
}

function Body({ slug, caps }: { slug: string; caps: Caps }) {
  switch (slug) {
    case "": return <LibraryDashboard caps={caps} />;
    case "catalogue": return <CatalogueScreen caps={caps} />;
    case "circulation": return <CirculationScreen caps={caps} />;
    case "reservations": return <ReservationsScreen caps={caps} />;
    case "members": return <MembersScreen caps={caps} />;
    case "fines": return <FinesScreen caps={caps} />;
    case "acquisitions": return <AcquisitionsScreen caps={caps} />;
    case "digital": return <DigitalScreen caps={caps} />;
    case "reports": return <ReportsScreen caps={caps} />;
    case "audit": return <AuditScreen caps={caps} />;
    default: return null;
  }
}
