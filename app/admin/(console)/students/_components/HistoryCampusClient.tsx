"use client";

import { useMemo, useState } from "react";
import type { CampusStudentSnapshot, StudentAuditEvent } from "../_lib/audit";
import { formatDateShort } from "../_lib/api";
import { EmptyBox, GlassPanel, KpiTile, StatusPill } from "./StudentsUI";

export function HistoryCampusClient({
  schoolName,
  events,
  snapshot,
}: {
  schoolName: string;
  events: StudentAuditEvent[];
  snapshot: CampusStudentSnapshot;
}) {
  const [resourceFilter, setResourceFilter] = useState("");
  const [q, setQ] = useState("");

  const resourceTypes = useMemo(
    () => Array.from(new Set(events.map((e) => e.resource_type))).sort(),
    [events],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return events.filter((ev) => {
      if (resourceFilter && ev.resource_type !== resourceFilter) return false;
      if (!needle) return true;
      return (
        ev.action.toLowerCase().includes(needle) ||
        ev.resource_type.toLowerCase().includes(needle) ||
        (ev.actor_role ?? "").toLowerCase().includes(needle) ||
        JSON.stringify(ev.metadata).toLowerCase().includes(needle)
      );
    });
  }, [events, resourceFilter, q]);

  return (
    <div className="space-y-5">
      {/* Campus-Specific Student Management Overview */}
      <GlassPanel
        title="Campus-Specific Student Management"
        subtitle={`Active campus scope for ${schoolName}`}
        action={<StatusPill label="Primary Campus Active" tone="emerald" />}
      >
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <KpiTile label="Total Students" value={snapshot.totalStudents} hint={`${snapshot.activeStudents} active • ${snapshot.alumniOrLeft} alumni/left`} accent="#0A2142" />
          <KpiTile label="Academic Sessions" value={snapshot.totalSessions} hint="Configured in this campus" accent="#D49B27" />
          <KpiTile label="Classes" value={snapshot.totalClasses} hint="Active grade levels" accent="#0284C7" />
          <KpiTile label="Sections" value={snapshot.totalSections} hint="Class sections in campus" accent="#059669" />
        </div>
        <div className="mt-4 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <strong>Multi-Campus Scope (M28 Integration):</strong> This tenant currently runs in single-campus mode because the M28 Multi-Campus backend tables and <code>/api/v1/campuses</code> switcher contract are not yet merged onto this branch. All student records, enrollments, and audit events are strictly isolated to <strong>{schoolName}</strong>.
        </div>
      </GlassPanel>

      {/* Student History & Audit Trail */}
      <GlassPanel
        title="Student History & DPDP Audit Trail"
        subtitle="Immutable record of student admissions, profile updates, enrollments, promotions, certificates, and ID card events."
      >
        <div className="mb-4 flex flex-wrap gap-2.5">
          <input
            type="search"
            className="m3-input max-w-sm text-xs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by action, role, or metadata…"
            aria-label="Filter audit events"
          />
          <select
            className="m3-input w-auto text-xs"
            value={resourceFilter}
            onChange={(e) => setResourceFilter(e.target.value)}
            aria-label="Filter by resource type"
          >
            <option value="">All Resource Types</option>
            {resourceTypes.map((rt) => (
              <option key={rt} value={rt}>
                {rt.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <EmptyBox
            title="No audit events match your filter"
            description="Student admissions, status updates, promotion batches, certificates, and credential actions will appear here automatically."
          />
        ) : (
          <div className="m3-table-wrap">
            <table className="m3-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Resource</th>
                  <th>Actor Role</th>
                  <th>Details</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((ev) => {
                  const metaEntries = Object.entries(ev.metadata ?? {}).slice(0, 4);
                  return (
                    <tr key={ev.id}>
                      <td className="font-mono text-xs font-semibold text-[#0A2142]">{ev.action}</td>
                      <td>
                        <StatusPill label={ev.resource_type.replace(/_/g, " ")} tone="navy" />
                      </td>
                      <td className="text-xs capitalize text-slate-600">{(ev.actor_role ?? "system").replace(/_/g, " ")}</td>
                      <td className="text-xs text-slate-600">
                        {metaEntries.length === 0 ? (
                          "—"
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {metaEntries.map(([k, v]) => (
                              <span key={k} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                                {k}: {typeof v === "object" ? JSON.stringify(v) : String(v)}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-xs text-slate-500">{formatDateShort(ev.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
