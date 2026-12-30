"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type AlumniProfileDetail,
  type AlumniProfileSummary,
  type DirectoryEntry,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
} from "../_components/AlumniUI";

type DirectoryTab = "staff" | "alumni" | "public";

export default function DirectoryConsole() {
  const [tab, setTab] = useState<DirectoryTab>("staff");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [passingYear, setPassingYear] = useState("");
  const [programme, setProgramme] = useState("");
  const [campusId, setCampusId] = useState("");
  const [sort, setSort] = useState("full_name");
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const [staffRows, setStaffRows] = useState<AlumniProfileSummary[]>([]);
  const [alumniRows, setAlumniRows] = useState<DirectoryEntry[]>([]);
  const [publicRows, setPublicRows] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<AlumniProfileDetail | null>(null);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === "staff") {
        const res = await alumniApi.listProfiles({
          q: q || undefined,
          status: status || undefined,
          passing_year: passingYear || undefined,
          programme: programme || undefined,
          campus_id: campusId || undefined,
          sort,
          limit,
          offset,
        });
        setStaffRows(extractList<AlumniProfileSummary>(res, ["profiles", "items", "rows"]));
      } else if (tab === "alumni") {
        const res = await alumniApi.getAlumniDirectory({
          q: q || undefined,
          passing_year: passingYear || undefined,
          programme: programme || undefined,
          campus_id: campusId || undefined,
          limit,
          offset,
        });
        setAlumniRows(extractList<DirectoryEntry>(res, ["directory", "profiles", "items", "rows"]));
      } else {
        const res = await alumniApi.getPublicDirectory({
          q: q || undefined,
          passing_year: passingYear || undefined,
        });
        setPublicRows(extractList<DirectoryEntry>(res, ["alumni", "directory", "items", "rows"]));
      }
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, [tab, q, status, passingYear, programme, campusId, sort, offset]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDirectory();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDirectory]);

  async function openProfileDetail(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setSelectedProfile(null);
    setError(null);
    try {
      const profile = await alumniApi.getProfile(id);
      setSelectedProfile(profile);
    } catch (err) {
      setError(mapAlumniApiError(err));
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Privacy-First Directory"
        title="Alumni Directory"
        subtitle="Staff search without contact leakage, privacy-filtered alumni directory, and public site feed preview."
        actions={
          <button type="button" className="alu-btn alu-btn-secondary" onClick={() => void loadDirectory()}>
            Refresh
          </button>
        }
      />

      <BoundaryDisclosure
        title="Privacy & Audit Logging Notice"
        text="Directory lists never expose personal email addresses or phone numbers. Opening a full profile record in the staff directory is logged in the immutable audit trail. Alumni privacy switches are enforced strictly on both the alumni directory and public site preview."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`alu-btn alu-btn-sm ${tab === "staff" ? "alu-btn-primary" : "alu-btn-secondary"}`}
          onClick={() => {
            setTab("staff");
            setOffset(0);
          }}
        >
          Staff Directory (No Contact in List)
        </button>
        <button
          type="button"
          className={`alu-btn alu-btn-sm ${tab === "alumni" ? "alu-btn-primary" : "alu-btn-secondary"}`}
          onClick={() => {
            setTab("alumni");
            setOffset(0);
          }}
        >
          Privacy-Filtered Alumni Directory
        </button>
        <button
          type="button"
          className={`alu-btn alu-btn-sm ${tab === "public" ? "alu-btn-primary" : "alu-btn-secondary"}`}
          onClick={() => {
            setTab("public");
            setOffset(0);
          }}
        >
          Public Site Feed Preview
        </button>
      </div>

      <Panel
        title="Search & Filters"
        subtitle="Filter by name, passing batch, programme, campus, or verification status."
        actions={
          <button
            type="button"
            className="alu-btn alu-btn-primary alu-btn-sm"
            onClick={() => {
              setOffset(0);
              void loadDirectory();
            }}
          >
            Search
          </button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="alu-label" htmlFor="dir-q">Search Name / Keyword</label>
            <input
              id="dir-q"
              className="alu-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, employer, city..."
            />
          </div>
          <div>
            <label className="alu-label" htmlFor="dir-year">Passing Year</label>
            <input
              id="dir-year"
              className="alu-input"
              type="number"
              value={passingYear}
              onChange={(e) => setPassingYear(e.target.value)}
              placeholder="e.g. 2020"
            />
          </div>
          {tab !== "public" ? (
            <>
              <div>
                <label className="alu-label" htmlFor="dir-prog">Programme</label>
                <input
                  id="dir-prog"
                  className="alu-input"
                  value={programme}
                  onChange={(e) => setProgramme(e.target.value)}
                  placeholder="Science / Commerce..."
                />
              </div>
              <div>
                <label className="alu-label" htmlFor="dir-campus">Campus ID</label>
                <input
                  id="dir-campus"
                  className="alu-input"
                  value={campusId}
                  onChange={(e) => setCampusId(e.target.value)}
                  placeholder="All campuses"
                />
              </div>
            </>
          ) : null}
          {tab === "staff" ? (
            <div>
              <label className="alu-label" htmlFor="dir-status">Status & Sort</label>
              <div className="flex gap-2">
                <select
                  id="dir-status"
                  className="alu-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="verified">Verified</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                  <option value="archived">Archived</option>
                </select>
                <select
                  aria-label="Sort order"
                  className="alu-select"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="full_name">Name</option>
                  <option value="passing_year">Batch</option>
                  <option value="created_at">Newest</option>
                </select>
              </div>
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel
        title={
          tab === "staff"
            ? "Staff Directory Results"
            : tab === "alumni"
              ? "Alumni Directory (Consent & Field Privacy Applied)"
              : "Public Site Directory Feed (/api/alumni/directory)"
        }
        subtitle={
          tab === "staff"
            ? "Contact details are omitted from list responses. Opening a record logs an audit event."
            : tab === "alumni"
              ? "Only verified alumni with directory consent appear; hidden fields are omitted."
              : "Live preview of what external visitors see on the school's public alumni page."
        }
      >
        {loading ? (
          <LoadingBlock label="Loading directory..." />
        ) : tab === "staff" ? (
          staffRows.length === 0 ? (
            <EmptyState title="No matching profiles" description="Adjust your search filters or add a new alumni profile." />
          ) : (
            <>
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>Full Name</th>
                      <th>Batch</th>
                      <th>Programme</th>
                      <th>Status</th>
                      <th>Location / Role</th>
                      <th>Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffRows.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold text-[#10243D]">{p.full_name}</td>
                        <td className="alu-num">{p.passing_year ?? "—"}</td>
                        <td>{p.programme ?? "—"}</td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="text-xs text-[#52647C]">
                          {[p.job_title, p.employer, p.city].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void openProfileDetail(p.id)}
                          >
                            Open (Logged)
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between mt-4">
                <span className="text-xs text-[#52647C]">
                  Showing {staffRows.length} records (offset {offset})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="alu-btn alu-btn-sm alu-btn-secondary"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="alu-btn alu-btn-sm alu-btn-secondary"
                    disabled={staffRows.length < limit}
                    onClick={() => setOffset(offset + limit)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )
        ) : (
          (() => {
            const rows = tab === "alumni" ? alumniRows : publicRows;
            if (rows.length === 0) {
              return (
                <EmptyState
                  title="No consented directory entries"
                  description="Only verified alumni who opted into directory visibility appear here."
                />
              );
            }
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {rows.map((entry, idx) => (
                  <div key={entry.id ?? `entry-${idx}`} className="alu-kpi-card">
                    <div className="font-bold text-[#10243D] text-base">
                      {entry.full_name ?? entry.name ?? "Alumnus"}
                    </div>
                    <div className="text-xs text-[#8a6416] font-semibold mt-0.5">
                      {entry.passing_year ?? entry.graduation_year
                        ? `Class of ${entry.passing_year ?? entry.graduation_year}`
                        : "Graduation year hidden"}
                      {entry.programme ? ` · ${entry.programme}` : ""}
                    </div>
                    <div className="text-xs text-[#52647C] mt-2 space-y-1">
                      {entry.job_title || entry.employer ? (
                        <div>{[entry.job_title, entry.employer].filter(Boolean).join(" at ")}</div>
                      ) : null}
                      {entry.city || entry.country ? (
                        <div>{[entry.city, entry.country].filter(Boolean).join(", ")}</div>
                      ) : null}
                      {entry.bio ? <p className="mt-1 line-clamp-3">{entry.bio}</p> : null}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()
        )}
      </Panel>

      <ModalShell open={detailOpen} title="Alumni Profile Detail (Audit Logged)" onClose={() => setDetailOpen(false)}>
        <div className="space-y-4">
          <div className="alu-alert alu-alert-warning">
            <strong>Opening this record is logged.</strong> Access to full alumni contact details is recorded in the M33 audit log.
          </div>
          {detailLoading ? (
            <LoadingBlock label="Fetching profile record..." />
          ) : selectedProfile ? (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-lg font-bold text-[#10243D]">{selectedProfile.full_name}</div>
                  <div className="text-xs text-[#52647C]">
                    Batch {selectedProfile.passing_year ?? "—"} · {selectedProfile.programme ?? "—"} · Version {selectedProfile.version ?? 1}
                  </div>
                </div>
                <StatusBadge status={selectedProfile.status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#10243D]/10">
                <div>
                  <span className="alu-label">Email</span>
                  <div>{selectedProfile.email ?? "Not provided"}</div>
                </div>
                <div>
                  <span className="alu-label">Phone</span>
                  <div>{selectedProfile.phone ?? "Not provided"}</div>
                </div>
                <div>
                  <span className="alu-label">Employer & Role</span>
                  <div>{[selectedProfile.job_title, selectedProfile.employer].filter(Boolean).join(" · ") || "—"}</div>
                </div>
                <div>
                  <span className="alu-label">Location</span>
                  <div>{[selectedProfile.city, selectedProfile.country].filter(Boolean).join(", ") || "—"}</div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#10243D]/10">
                <span className="alu-label">Privacy Consent Flags</span>
                <div className="flex flex-wrap gap-2 mt-1">
                  <StatusBadge status={selectedProfile.directory_consent ? "verified" : "inactive"} />
                  <span className="text-xs text-[#52647C]">
                    Graduation: {selectedProfile.show_graduation ? "Shown" : "Hidden"} · Employment:{" "}
                    {selectedProfile.show_employment ? "Shown" : "Hidden"} · City:{" "}
                    {selectedProfile.show_city ? "Shown" : "Hidden"}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </ModalShell>
    </div>
  );
}
