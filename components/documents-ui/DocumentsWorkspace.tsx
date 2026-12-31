"use client";

import { useMemo, useState } from "react";
import { createDocumentsApi } from "./api";
import { AuditTab } from "./AuditTab";
import { CertificatesTab } from "./CertificatesTab";
import { LibraryTab } from "./LibraryTab";
import { OverviewTab } from "./OverviewTab";
import { DOC_TABS_OFFICE, parseTab, type DocTab } from "./ui-logic";

const LABEL: Record<DocTab, string> = { overview: "Overview", library: "Library", certificates: "Certificates", audit: "Audit log" };

/**
 * The documents workspace. `office` is the principal/administrator view (overview, library, certificates, audit);
 * `family` is the guardian/student/staff view (only what the school has made available to them).
 */
export function DocumentsWorkspace({ mode, role, canManage, canAdmin, canAudit, initialTab }: { mode: "office" | "family"; role: string; canManage: boolean; canAdmin: boolean; canAudit: boolean; initialTab?: string }) {
  const api = useMemo(() => createDocumentsApi(), []);
  const tabs = useMemo(() => (mode === "family" ? (["library"] as const) : DOC_TABS_OFFICE.filter((t) => (t === "overview" ? canAdmin : t === "audit" ? canAudit : t === "certificates" ? canAdmin : true))), [mode, canAdmin, canAudit]);
  const [tab, setTab] = useState<DocTab>(parseTab(initialTab, tabs));
  const choose = (t: DocTab) => { setTab(t); if (typeof window !== "undefined") window.history.replaceState(null, "", `?tab=${t}`); };
  return (
    <div className="space-y-5">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label="Documents sections" className="flex flex-wrap gap-1 rounded-full bg-[#EEF2F6] p-1">
          {tabs.map((t) => <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} type="button" onClick={() => choose(t)}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-[#0F746C] ${tab === t ? "bg-white text-[#0F746C] shadow-xs" : "text-[#475569] hover:text-[#202B45]"}`}>{LABEL[t]}</button>)}
        </div>
      ) : null}
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? <OverviewTab api={api} canSetRequirements={role === "principal" || role === "super_admin"} /> : null}
        {tab === "library" ? <LibraryTab api={api} mode={mode} canManage={canManage} /> : null}
        {tab === "certificates" ? <CertificatesTab api={api} role={role} /> : null}
        {tab === "audit" ? <AuditTab api={api} /> : null}
      </div>
    </div>
  );
}
