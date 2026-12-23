"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ClipboardCheck,
  FileHeart,
  FileText,
  Pill,
  Search,
  Share2,
  ShieldCheck,
  Syringe,
  Trash2,
  UserCheck,
} from "lucide-react";
import {
  generateIdempotencyKey,
  isUuid,
  medicalApi,
  type DisclosureItem,
  type ImmunizationItem,
  type MedicalDocumentItem,
  type MedicationHistoryEntry,
  type ScreeningItem,
  type StudentMedicalProfileResponse,
} from "../_lib/api";
import {
  formatMedicalDate,
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "../_components/MedicalUI";

type ProfileTab = "profile" | "medications" | "consents" | "immunizations" | "documents" | "disclosures";

const BLOOD_GROUPS = ["unknown", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
const CONSENT_KINDS = [
  "medication_administration",
  "emergency_treatment",
  "data_sharing",
  "screening",
  "counselling",
] as const;
const DISCLOSURE_CATS = ["allergy", "conditions", "medication", "immunization", "incidents", "contacts", "documents"] as const;

export function StudentMedicalConsole() {
  const searchParams = useSearchParams();
  const initialStudentId = searchParams?.get("student_id") ?? "";

  const [studentInput, setStudentInput] = useState(initialStudentId);
  const [activeStudentId, setActiveStudentId] = useState(initialStudentId);
  const [tab, setTab] = useState<ProfileTab>("profile");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [record, setRecord] = useState<StudentMedicalProfileResponse | null>(null);
  const [medHistory, setMedHistory] = useState<MedicationHistoryEntry[]>([]);
  const [immunizations, setImmunizations] = useState<ImmunizationItem[]>([]);
  const [screenings, setScreenings] = useState<ScreeningItem[]>([]);
  const [documents, setDocuments] = useState<MedicalDocumentItem[]>([]);
  const [disclosures, setDisclosures] = useState<DisclosureItem[]>([]);

  // Profile edit state
  const [bloodGroup, setBloodGroup] = useState<string>("unknown");
  const [heightCm, setHeightCm] = useState<string>("");
  const [weightKg, setWeightKg] = useState<string>("");
  const [physicianName, setPhysicianName] = useState<string>("");
  const [physicianPhone, setPhysicianPhone] = useState<string>("");
  const [historySummary, setHistorySummary] = useState<string>("");
  const [emergencyNote, setEmergencyNote] = useState<string>("");

  // Condition form
  const [condKind, setCondKind] = useState<"allergy" | "chronic" | "disability" | "dietary" | "other">("allergy");
  const [condName, setCondName] = useState("");
  const [condSeverity, setCondSeverity] = useState<"mild" | "moderate" | "severe" | "life_threatening">("moderate");
  const [condReaction, setCondReaction] = useState("");
  const [condActionPlan, setCondActionPlan] = useState("");
  const [condIsAlert, setCondIsAlert] = useState(true);

  // Contact form
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("+91");
  const [contactRelation, setContactRelation] = useState("");
  const [contactPriority, setContactPriority] = useState("1");
  const [contactCanAuth, setContactCanAuth] = useState(true);

  // Medication order form
  const [medName, setMedName] = useState("");
  const [medDose, setMedDose] = useState("");
  const [medRoute, setMedRoute] = useState<"oral" | "inhaled" | "topical" | "injection" | "drops" | "other">("oral");
  const [medFreq, setMedFreq] = useState("");
  const [medPrescriber, setMedPrescriber] = useState("");
  const [medInstructions, setMedInstructions] = useState("");
  const [medRequiresConsent, setMedRequiresConsent] = useState(true);

  // Administer dose form
  const [adminMedId, setAdminMedId] = useState("");
  const [adminOutcome, setAdminOutcome] = useState<"given" | "refused" | "missed" | "held">("given");
  const [adminDose, setAdminDose] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [adminOverride, setAdminOverride] = useState(false);

  // Consent form
  const [consentGuardianId, setConsentGuardianId] = useState("");
  const [consentKind, setConsentKind] = useState<(typeof CONSENT_KINDS)[number]>("medication_administration");
  const [consentScope, setConsentScope] = useState("");
  const [consentValidTo, setConsentValidTo] = useState("");
  const [revokeReason, setRevokeReason] = useState("");

  // Immunization form
  const [vaccineName, setVaccineName] = useState("");
  const [vaccineDoseNo, setVaccineDoseNo] = useState("1");
  const [vaccineStatus, setVaccineStatus] = useState<"given" | "due" | "overdue" | "exempt">("given");
  const [vaccineDate, setVaccineDate] = useState("");
  const [vaccineFacility, setVaccineFacility] = useState("");

  // Screening form
  const [screenKind, setScreenKind] = useState<"vision" | "hearing" | "dental" | "height_weight" | "general">("vision");
  const [screenDate, setScreenDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [screenOutcome, setScreenOutcome] = useState<"normal" | "follow_up" | "referred">("normal");
  const [screenFollowUp, setScreenFollowUp] = useState("");
  const [screenNote, setScreenNote] = useState("");
  const [screenNotify, setScreenNotify] = useState(true);

  // Document link form
  const [docKind, setDocKind] = useState<"medical_certificate" | "prescription" | "vaccination_card" | "consent_form" | "report" | "other">("medical_certificate");
  const [docLabel, setDocLabel] = useState("");
  const [docRef, setDocRef] = useState("m25:doc:");

  // Disclosure form
  const [discRecipient, setDiscRecipient] = useState("");
  const [discPurpose, setDiscPurpose] = useState("");
  const [discCategories, setDiscCategories] = useState<string[]>(["allergy"]);

  const [busy, setBusy] = useState(false);

  const hydrateProfileForm = useCallback((data: StudentMedicalProfileResponse) => {
    setBloodGroup(data.profile?.blood_group ?? "unknown");
    setHeightCm(data.profile?.height_cm != null ? String(data.profile.height_cm) : "");
    setWeightKg(data.profile?.weight_kg != null ? String(data.profile.weight_kg) : "");
    setPhysicianName(data.profile?.physician_name ?? "");
    setPhysicianPhone(data.profile?.physician_phone ?? "");
    setHistorySummary(data.profile?.history_summary ?? "");
    setEmergencyNote(data.profile?.emergency_treatment_note ?? "");
    const firstMed = data.medications[0];
    if (firstMed) {
      setAdminMedId((prev) => prev || firstMed.id);
    }
  }, []);

  const loadStudentBundle = useCallback(
    async (sid: string) => {
      if (!isUuid(sid)) {
        setError(new Error("Enter a valid Student UUID to inspect their clinical record."));
        return;
      }
      setLoading(true);
      setError(null);
      setNotice(null);
      try {
        const [prof, hist, imm, scr, docs, disc] = await Promise.allSettled([
          medicalApi.student.profile(sid),
          medicalApi.student.medicationHistory(sid, { limit: 50 }),
          medicalApi.immunizations.list({ student_id: sid, limit: 100 }),
          medicalApi.student.screenings(sid),
          medicalApi.student.documents(sid),
          medicalApi.student.disclosures(sid),
        ]);
        if (prof.status === "fulfilled") {
          setRecord(prof.value);
          hydrateProfileForm(prof.value);
        } else {
          setRecord(null);
          setError(prof.reason);
        }
        setMedHistory(hist.status === "fulfilled" ? hist.value.items ?? [] : []);
        setImmunizations(imm.status === "fulfilled" ? imm.value.items ?? [] : []);
        setScreenings(scr.status === "fulfilled" ? scr.value.items ?? [] : []);
        setDocuments(docs.status === "fulfilled" ? docs.value.items ?? [] : []);
        setDisclosures(disc.status === "fulfilled" ? disc.value.items ?? [] : []);
      } finally {
        setLoading(false);
      }
    },
    [hydrateProfileForm],
  );

  useEffect(() => {
    if (!initialStudentId || !isUuid(initialStudentId)) return;
    let active = true;
    void (async () => {
      try {
        const prof = await medicalApi.student.profile(initialStudentId);
        if (!active) return;
        setRecord(prof);
        hydrateProfileForm(prof);
        const [hist, imm, scr, docs, disc] = await Promise.allSettled([
          medicalApi.student.medicationHistory(initialStudentId, { limit: 50 }),
          medicalApi.immunizations.list({ student_id: initialStudentId, limit: 100 }),
          medicalApi.student.screenings(initialStudentId),
          medicalApi.student.documents(initialStudentId),
          medicalApi.student.disclosures(initialStudentId),
        ]);
        if (!active) return;
        setMedHistory(hist.status === "fulfilled" ? hist.value.items ?? [] : []);
        setImmunizations(imm.status === "fulfilled" ? imm.value.items ?? [] : []);
        setScreenings(scr.status === "fulfilled" ? scr.value.items ?? [] : []);
        setDocuments(docs.status === "fulfilled" ? docs.value.items ?? [] : []);
        setDisclosures(disc.status === "fulfilled" ? disc.value.items ?? [] : []);
      } catch (err) {
        if (active) setError(err);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialStudentId, hydrateProfileForm]);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = studentInput.trim();
    setActiveStudentId(trimmed);
    void loadStudentBundle(trimmed);
  };

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMessage);
      if (activeStudentId && isUuid(activeStudentId)) {
        await loadStudentBundle(activeStudentId);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <FileHeart size={13} aria-hidden />
              Clinical Student Record
            </span>
            <h1 className="med-hero-title med-display">Student Medical Profiles &amp; Care Records</h1>
            <p className="med-hero-subtitle">
              Version-locked clinical profiles, allergy action plans, guardian consents, append-only medication
              administration logs, immunizations, screenings, M25 documents, and audited disclosures.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="Every Read & Write Audited" />
          </div>
        </div>
      </section>

      <form className="med-card" onSubmit={handleLookup}>
        <div className="med-form-grid" style={{ alignItems: "end" }}>
          <div className="med-field" style={{ gridColumn: "span 2" }}>
            <label className="med-label" htmlFor="med-student-id">
              Student UUID (Campus-Scoped)
            </label>
            <input
              id="med-student-id"
              className="med-input med-tabular"
              value={studentInput}
              onChange={(e) => setStudentInput(e.target.value)}
              placeholder="e.g. 550e8400-e29b-41d4-a716-446655440000"
              required
            />
          </div>
          <div>
            <button type="submit" className="med-btn med-btn-primary" disabled={loading} style={{ width: "100%" }}>
              <Search size={15} aria-hidden />
              {loading ? "Loading Record…" : "Load Medical Profile"}
            </button>
          </div>
        </div>
      </form>

      {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
      {error ? (
        <MedErrorNotice
          error={error}
          onRetry={activeStudentId && isUuid(activeStudentId) ? () => void loadStudentBundle(activeStudentId) : undefined}
        />
      ) : null}

      {!record && !loading ? (
        <MedEmptyState
          icon={<FileHeart size={32} />}
          title="Select a student to inspect clinical records"
          description="Enter a student UUID from your campus or click any student from the Overview Alerts list. Out-of-scope students are never disclosed."
        />
      ) : null}

      {record ? (
        <>
          <section className="med-card">
            <div className="med-card-header">
              <div>
                <h2 className="med-card-title med-display">
                  {record.student_name}
                  <MedBadge tone="navy">Blood: {record.profile?.blood_group ?? "unknown"}</MedBadge>
                  <MedBadge tone="gold">v{record.profile?.version ?? 0}</MedBadge>
                </h2>
                <p className="med-card-desc">
                  Last updated: {formatMedicalDateTime(record.profile?.updated_at)} · {record.conditions.length} condition(s) ·{" "}
                  {record.medications.length} active medication(s) · {record.consents.length} consent(s)
                </p>
              </div>
              <div className="med-tabs" role="tablist" aria-label="Student medical sections" style={{ borderBottom: "none", paddingBottom: 0 }}>
                {(
                  [
                    ["profile", "Profile & Allergies", AlertTriangle],
                    ["medications", "Medications", Pill],
                    ["consents", "Consents", ShieldCheck],
                    ["immunizations", "Immunizations & Screenings", Syringe],
                    ["documents", "Documents", FileText],
                    ["disclosures", "Disclosures", Share2],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    data-active={tab === key ? "true" : "false"}
                    className="med-tab"
                    onClick={() => setTab(key)}
                  >
                    <Icon size={14} aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {tab === "profile" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                <form
                  className="med-form-grid"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      async () => {
                        await medicalApi.student.saveProfile(record.student_id, {
                          blood_group: bloodGroup,
                          height_cm: heightCm ? Number(heightCm) : null,
                          weight_kg: weightKg ? Number(weightKg) : null,
                          physician_name: physicianName.trim() || null,
                          physician_phone: physicianPhone.trim() || null,
                          history_summary: historySummary.trim() || null,
                          emergency_treatment_note: emergencyNote.trim() || null,
                          expected_version: record.profile?.version,
                        });
                      },
                      "Student medical profile saved with optimistic version verification.",
                    );
                  }}
                >
                  <div className="med-field">
                    <label className="med-label">Blood Group</label>
                    <select className="med-select" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)}>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="med-field">
                    <label className="med-label">Height (cm)</label>
                    <input className="med-input med-tabular" type="number" step="0.1" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
                  </div>
                  <div className="med-field">
                    <label className="med-label">Weight (kg)</label>
                    <input className="med-input med-tabular" type="number" step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
                  </div>
                  <div className="med-field">
                    <label className="med-label">Physician Name</label>
                    <input className="med-input" value={physicianName} onChange={(e) => setPhysicianName(e.target.value)} />
                  </div>
                  <div className="med-field">
                    <label className="med-label">Physician Phone</label>
                    <input className="med-input" value={physicianPhone} onChange={(e) => setPhysicianPhone(e.target.value)} />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Emergency Treatment Note (Shown on Alert Card)</label>
                    <textarea className="med-textarea" value={emergencyNote} onChange={(e) => setEmergencyNote(e.target.value)} />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Clinical History Summary</label>
                    <textarea className="med-textarea" value={historySummary} onChange={(e) => setHistorySummary(e.target.value)} />
                  </div>
                  <div className="med-field-full">
                    <button type="submit" className="med-btn med-btn-primary" disabled={busy}>
                      <ClipboardCheck size={15} aria-hidden />
                      Save Profile (v{record.profile?.version ?? 0})
                    </button>
                  </div>
                </form>

                <div className="med-grid-2">
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    <h3 className="med-card-title med-display">Allergies &amp; Medical Conditions</h3>
                    {record.conditions.length === 0 ? (
                      <MedBanner tone="info">No active conditions or allergies recorded.</MedBanner>
                    ) : (
                      <div className="med-table-wrap">
                        <table className="med-table">
                          <thead>
                            <tr>
                              <th>Condition</th>
                              <th>Severity</th>
                              <th>Action Plan</th>
                            </tr>
                          </thead>
                          <tbody>
                            {record.conditions.map((c) => (
                              <tr key={c.id}>
                                <td>
                                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                                  <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>
                                    {c.kind} {c.reaction ? `· ${c.reaction}` : ""}
                                  </div>
                                </td>
                                <td>
                                  <MedBadge tone={severityTone(c.severity)}>{c.severity.replace("_", " ")}</MedBadge>
                                </td>
                                <td style={{ fontSize: "0.8rem" }}>{c.action_plan || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          async () => {
                            await medicalApi.student.saveCondition(record.student_id, {
                              kind: condKind,
                              name: condName.trim(),
                              severity: condSeverity,
                              reaction: condReaction.trim() || null,
                              action_plan: condActionPlan.trim() || null,
                              is_alert: condIsAlert,
                              status: "active",
                            });
                            setCondName("");
                            setCondReaction("");
                            setCondActionPlan("");
                          },
                          "Condition/allergy recorded on student profile.",
                        );
                      }}
                    >
                      <div className="med-field">
                        <label className="med-label">Kind</label>
                        <select className="med-select" value={condKind} onChange={(e) => setCondKind(e.target.value as typeof condKind)}>
                          <option value="allergy">Allergy</option>
                          <option value="chronic">Chronic</option>
                          <option value="disability">Disability</option>
                          <option value="dietary">Dietary</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div className="med-field">
                        <label className="med-label">Severity</label>
                        <select className="med-select" value={condSeverity} onChange={(e) => setCondSeverity(e.target.value as typeof condSeverity)}>
                          <option value="mild">Mild</option>
                          <option value="moderate">Moderate</option>
                          <option value="severe">Severe</option>
                          <option value="life_threatening">Life Threatening</option>
                        </select>
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-label">Condition / Allergen Name</label>
                        <input className="med-input" value={condName} onChange={(e) => setCondName(e.target.value)} required placeholder="e.g. Peanut allergy / Asthma" />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Reaction</label>
                        <input className="med-input" value={condReaction} onChange={(e) => setCondReaction(e.target.value)} placeholder="e.g. Anaphylaxis / Wheezing" />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Action Plan</label>
                        <input className="med-input" value={condActionPlan} onChange={(e) => setCondActionPlan(e.target.value)} placeholder="e.g. Administer EpiPen & call ambulance" />
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-checkbox-row">
                          <input type="checkbox" checked={condIsAlert} onChange={(e) => setCondIsAlert(e.target.checked)} />
                          Flag on Emergency Alert Card
                        </label>
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !condName.trim()}>
                          Add Condition / Allergy
                        </button>
                      </div>
                    </form>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    <h3 className="med-card-title med-display">Emergency Contacts</h3>
                    {record.contacts.length === 0 ? (
                      <MedBanner tone="info">No emergency contacts saved yet.</MedBanner>
                    ) : (
                      <div className="med-table-wrap">
                        <table className="med-table">
                          <thead>
                            <tr>
                              <th>Priority</th>
                              <th>Contact</th>
                              <th>Phone</th>
                            </tr>
                          </thead>
                          <tbody>
                            {record.contacts.map((ct) => (
                              <tr key={ct.id}>
                                <td className="med-tabular">#{ct.priority}</td>
                                <td>
                                  <div style={{ fontWeight: 600 }}>{ct.name}</div>
                                  <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>
                                    {ct.relationship ?? "Guardian"} {ct.can_authorize_treatment ? "· Can authorize treatment" : ""}
                                  </div>
                                </td>
                                <td className="med-tabular">{ct.phone}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          async () => {
                            await medicalApi.student.saveContact(record.student_id, {
                              full_name: contactName.trim(),
                              phone: contactPhone.trim(),
                              relationship: contactRelation.trim(),
                              priority: Number(contactPriority) || 1,
                              can_authorize_treatment: contactCanAuth,
                              active: true,
                            });
                            setContactName("");
                            setContactRelation("");
                          },
                          "Emergency contact added.",
                        );
                      }}
                    >
                      <div className="med-field">
                        <label className="med-label">Full Name</label>
                        <input className="med-input" value={contactName} onChange={(e) => setContactName(e.target.value)} required />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Phone (E.164, e.g. +9198...)</label>
                        <input className="med-input med-tabular" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} required />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Relationship</label>
                        <input className="med-input" value={contactRelation} onChange={(e) => setContactRelation(e.target.value)} required placeholder="Mother / Uncle" />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Priority (1-9)</label>
                        <input className="med-input med-tabular" type="number" min={1} max={9} value={contactPriority} onChange={(e) => setContactPriority(e.target.value)} />
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-checkbox-row">
                          <input type="checkbox" checked={contactCanAuth} onChange={(e) => setContactCanAuth(e.target.checked)} />
                          Authorized to approve emergency treatment
                        </label>
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !contactName.trim()}>
                          Save Emergency Contact
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              </div>
            ) : null}

            {tab === "medications" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                <div className="med-grid-2">
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    <h3 className="med-card-title med-display">Active Medication Orders</h3>
                    {record.medications.length === 0 ? (
                      <MedBanner tone="info">No active medication orders for this student.</MedBanner>
                    ) : (
                      <div className="med-table-wrap">
                        <table className="med-table">
                          <thead>
                            <tr>
                              <th>Medication</th>
                              <th>Schedule</th>
                              <th>Consent</th>
                            </tr>
                          </thead>
                          <tbody>
                            {record.medications.map((m) => (
                              <tr key={m.id}>
                                <td>
                                  <div style={{ fontWeight: 600 }}>{m.name}</div>
                                  <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>
                                    {m.dose} · {m.route}
                                  </div>
                                </td>
                                <td>{m.frequency}</td>
                                <td>
                                  <MedBadge tone={m.requires_consent ? "amber" : "teal"}>
                                    {m.requires_consent ? "Consent req." : "Standing"}
                                  </MedBadge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          async () => {
                            await medicalApi.student.saveMedication(record.student_id, {
                              name: medName.trim(),
                              dose: medDose.trim(),
                              route: medRoute,
                              frequency: medFreq.trim(),
                              prescriber: medPrescriber.trim() || undefined,
                              instructions: medInstructions.trim() || undefined,
                              requires_consent: medRequiresConsent,
                              status: "active",
                            });
                            setMedName("");
                            setMedDose("");
                            setMedFreq("");
                            setMedInstructions("");
                          },
                          "Medication order saved.",
                        );
                      }}
                    >
                      <div className="med-field">
                        <label className="med-label">Medication Name</label>
                        <input className="med-input" value={medName} onChange={(e) => setMedName(e.target.value)} required />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Dose</label>
                        <input className="med-input" value={medDose} onChange={(e) => setMedDose(e.target.value)} required placeholder="e.g. 2 puffs / 250mg" />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Route</label>
                        <select className="med-select" value={medRoute} onChange={(e) => setMedRoute(e.target.value as typeof medRoute)}>
                          <option value="oral">Oral</option>
                          <option value="inhaled">Inhaled</option>
                          <option value="topical">Topical</option>
                          <option value="injection">Injection</option>
                          <option value="drops">Drops</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div className="med-field">
                        <label className="med-label">Frequency</label>
                        <input className="med-input" value={medFreq} onChange={(e) => setMedFreq(e.target.value)} required placeholder="e.g. After lunch / PRN" />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Prescriber</label>
                        <input className="med-input" value={medPrescriber} onChange={(e) => setMedPrescriber(e.target.value)} />
                      </div>
                      <div className="med-field">
                        <label className="med-label">Instructions</label>
                        <input className="med-input" value={medInstructions} onChange={(e) => setMedInstructions(e.target.value)} />
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-checkbox-row">
                          <input type="checkbox" checked={medRequiresConsent} onChange={(e) => setMedRequiresConsent(e.target.checked)} />
                          Requires documented guardian consent before administration
                        </label>
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !medName.trim()}>
                          Add Medication Order
                        </button>
                      </div>
                    </form>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    <h3 className="med-card-title med-display">Record Dose Administration (Append-Only)</h3>
                    <form
                      className="med-form-grid"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!adminMedId) return;
                        void runAction(
                          async () => {
                            const res = await medicalApi.medications.administer(adminMedId, {
                              idempotency_key: generateIdempotencyKey("dose"),
                              outcome: adminOutcome,
                              dose_given: adminDose.trim() || undefined,
                              note: adminNote.trim() || undefined,
                              emergency_override: adminOverride || undefined,
                            });
                            if (!res.administered && res.reason) {
                              setNotice(`Recorded as ${res.outcome}: ${res.reason}`);
                            }
                            setAdminDose("");
                            setAdminNote("");
                            setAdminOverride(false);
                          },
                          "Medication administration entry recorded.",
                        );
                      }}
                    >
                      <div className="med-field med-field-full">
                        <label className="med-label">Medication Order</label>
                        <select className="med-select" value={adminMedId} onChange={(e) => setAdminMedId(e.target.value)} required>
                          <option value="">Select medication…</option>
                          {record.medications.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.dose})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="med-field">
                        <label className="med-label">Outcome</label>
                        <select className="med-select" value={adminOutcome} onChange={(e) => setAdminOutcome(e.target.value as typeof adminOutcome)}>
                          <option value="given">Given</option>
                          <option value="held">Held</option>
                          <option value="refused">Refused</option>
                          <option value="missed">Missed</option>
                        </select>
                      </div>
                      <div className="med-field">
                        <label className="med-label">Dose Given</label>
                        <input className="med-input" value={adminDose} onChange={(e) => setAdminDose(e.target.value)} placeholder="Optional override" />
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-label">Clinical Note</label>
                        <input className="med-input" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Observed response or hold reason" />
                      </div>
                      <div className="med-field med-field-full">
                        <label className="med-checkbox-row">
                          <input type="checkbox" checked={adminOverride} onChange={(e) => setAdminOverride(e.target.checked)} />
                          Emergency override (when consent/interval check applies in life-saving care)
                        </label>
                      </div>
                      <div className="med-field-full">
                        <button type="submit" className="med-btn med-btn-primary" disabled={busy || !adminMedId}>
                          Log Administration
                        </button>
                      </div>
                    </form>

                    <h4 className="med-label" style={{ marginTop: "0.5rem" }}>
                      Recent Administration History
                    </h4>
                    {medHistory.length === 0 ? (
                      <MedBanner tone="info">No medication doses logged yet.</MedBanner>
                    ) : (
                      <div className="med-table-wrap">
                        <table className="med-table">
                          <thead>
                            <tr>
                              <th>Time</th>
                              <th>Outcome</th>
                              <th>Note</th>
                            </tr>
                          </thead>
                          <tbody>
                            {medHistory.map((h) => (
                              <tr key={h.id}>
                                <td className="med-tabular">{formatMedicalDateTime(h.administered_at)}</td>
                                <td>
                                  <MedBadge tone={severityTone(h.outcome)}>{h.outcome}</MedBadge>
                                </td>
                                <td>{h.note || h.dose_given || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}

            {tab === "consents" ? (
              <div className="med-grid-2">
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <h3 className="med-card-title med-display">Documented Guardian Consents</h3>
                  {record.consents.length === 0 ? (
                    <MedBanner tone="warn">No active guardian consents on file.</MedBanner>
                  ) : (
                    <div className="med-table-wrap">
                      <table className="med-table">
                        <thead>
                          <tr>
                            <th>Consent Type</th>
                            <th>Status</th>
                            <th>Valid To</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {record.consents.map((k) => (
                            <tr key={k.id}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{k.kind.replace(/_/g, " ")}</div>
                                {k.scope ? <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>Scope: {k.scope}</div> : null}
                              </td>
                              <td>
                                <MedBadge tone={k.status === "active" ? "teal" : "neutral"}>{k.status}</MedBadge>
                              </td>
                              <td className="med-tabular">{formatMedicalDate(k.valid_to)}</td>
                              <td>
                                {k.status === "active" ? (
                                  <button
                                    type="button"
                                    className="med-btn med-btn-secondary med-btn-sm"
                                    disabled={busy}
                                    onClick={() => {
                                      const reason = revokeReason.trim() || "Revoked by guardian request";
                                      void runAction(async () => {
                                        await medicalApi.consents.revoke(k.id, reason);
                                      }, "Consent revoked.");
                                    }}
                                  >
                                    Revoke
                                  </button>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="med-field">
                    <label className="med-label">Revocation Reason (used when clicking Revoke)</label>
                    <input className="med-input" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} placeholder="e.g. Guardian withdrew written consent" />
                  </div>
                </div>

                <form
                  className="med-form-grid"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      async () => {
                        await medicalApi.student.recordConsent(record.student_id, {
                          guardian_id: consentGuardianId.trim(),
                          kind: consentKind,
                          scope: consentScope.trim() || undefined,
                          valid_to: consentValidTo || undefined,
                        });
                        setConsentScope("");
                      },
                      "Guardian consent recorded.",
                    );
                  }}
                >
                  <div className="med-field med-field-full">
                    <h3 className="med-card-title med-display">Record New Guardian Consent</h3>
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Guardian UUID</label>
                    <input className="med-input med-tabular" value={consentGuardianId} onChange={(e) => setConsentGuardianId(e.target.value)} required placeholder="Verified guardian UUID" />
                  </div>
                  <div className="med-field">
                    <label className="med-label">Consent Kind</label>
                    <select className="med-select" value={consentKind} onChange={(e) => setConsentKind(e.target.value as typeof consentKind)}>
                      {CONSENT_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k.replace(/_/g, " ")}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="med-field">
                    <label className="med-label">Valid Until (optional)</label>
                    <input className="med-input" type="date" value={consentValidTo} onChange={(e) => setConsentValidTo(e.target.value)} />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Scope / Named Recipient (required for data sharing)</label>
                    <input className="med-input" value={consentScope} onChange={(e) => setConsentScope(e.target.value)} placeholder="e.g. City Hospital / School Sports Camp" />
                  </div>
                  <div className="med-field-full">
                    <button type="submit" className="med-btn med-btn-primary" disabled={busy || !isUuid(consentGuardianId)}>
                      <UserCheck size={15} aria-hidden />
                      Record Consent
                    </button>
                  </div>
                </form>
              </div>
            ) : null}

            {tab === "immunizations" ? (
              <div className="med-grid-2">
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <h3 className="med-card-title med-display">Immunization Schedule</h3>
                  {immunizations.length === 0 ? (
                    <MedBanner tone="info">No immunization records for this student.</MedBanner>
                  ) : (
                    <div className="med-table-wrap">
                      <table className="med-table">
                        <thead>
                          <tr>
                            <th>Vaccine</th>
                            <th>Dose</th>
                            <th>Status</th>
                            <th>Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {immunizations.map((i) => (
                            <tr key={i.id}>
                              <td style={{ fontWeight: 600 }}>{i.vaccine}</td>
                              <td className="med-tabular">#{i.dose_no}</td>
                              <td>
                                <MedBadge tone={severityTone(i.status)}>{i.status}</MedBadge>
                              </td>
                              <td className="med-tabular">{formatMedicalDate(i.given_on ?? i.due_on)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <form
                    className="med-form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction(
                        async () => {
                          await medicalApi.immunizations.save({
                            student_id: record.student_id,
                            vaccine: vaccineName.trim(),
                            dose_no: Number(vaccineDoseNo) || 1,
                            status: vaccineStatus,
                            ...(vaccineStatus === "given" && vaccineDate ? { given_on: vaccineDate } : {}),
                            ...(vaccineStatus !== "given" && vaccineDate ? { due_on: vaccineDate } : {}),
                            facility: vaccineFacility.trim() || undefined,
                          });
                          setVaccineName("");
                          setVaccineFacility("");
                        },
                        "Immunization record saved.",
                      );
                    }}
                  >
                    <div className="med-field">
                      <label className="med-label">Vaccine</label>
                      <input className="med-input" value={vaccineName} onChange={(e) => setVaccineName(e.target.value)} required placeholder="e.g. MMR / Tdap" />
                    </div>
                    <div className="med-field">
                      <label className="med-label">Dose #</label>
                      <input className="med-input med-tabular" type="number" min={1} max={10} value={vaccineDoseNo} onChange={(e) => setVaccineDoseNo(e.target.value)} />
                    </div>
                    <div className="med-field">
                      <label className="med-label">Status</label>
                      <select className="med-select" value={vaccineStatus} onChange={(e) => setVaccineStatus(e.target.value as typeof vaccineStatus)}>
                        <option value="given">Given</option>
                        <option value="due">Due</option>
                        <option value="overdue">Overdue</option>
                        <option value="exempt">Exempt</option>
                      </select>
                    </div>
                    <div className="med-field">
                      <label className="med-label">Given / Due Date</label>
                      <input className="med-input" type="date" value={vaccineDate} onChange={(e) => setVaccineDate(e.target.value)} />
                    </div>
                    <div className="med-field med-field-full">
                      <label className="med-label">Clinic / Facility</label>
                      <input className="med-input" value={vaccineFacility} onChange={(e) => setVaccineFacility(e.target.value)} />
                    </div>
                    <div className="med-field-full">
                      <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !vaccineName.trim()}>
                        Save Immunization
                      </button>
                    </div>
                  </form>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <h3 className="med-card-title med-display">Health Screenings</h3>
                  {screenings.length === 0 ? (
                    <MedBanner tone="info">No health screenings recorded yet.</MedBanner>
                  ) : (
                    <div className="med-table-wrap">
                      <table className="med-table">
                        <thead>
                          <tr>
                            <th>Type</th>
                            <th>Date</th>
                            <th>Outcome</th>
                            <th>Follow-up</th>
                          </tr>
                        </thead>
                        <tbody>
                          {screenings.map((sc) => (
                            <tr key={sc.id}>
                              <td style={{ fontWeight: 600 }}>{sc.kind.replace("_", " ")}</td>
                              <td className="med-tabular">{formatMedicalDate(sc.screened_on)}</td>
                              <td>
                                <MedBadge tone={severityTone(sc.outcome)}>{sc.outcome.replace("_", " ")}</MedBadge>
                              </td>
                              <td className="med-tabular">{formatMedicalDate(sc.follow_up_on)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <form
                    className="med-form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction(
                        async () => {
                          await medicalApi.student.saveScreening(record.student_id, {
                            kind: screenKind,
                            screened_on: screenDate,
                            outcome: screenOutcome,
                            follow_up_on: screenFollowUp || undefined,
                            note: screenNote.trim() || undefined,
                            notify_guardians: screenNotify,
                          });
                          setScreenNote("");
                        },
                        "Health screening saved.",
                      );
                    }}
                  >
                    <div className="med-field">
                      <label className="med-label">Screening Kind</label>
                      <select className="med-select" value={screenKind} onChange={(e) => setScreenKind(e.target.value as typeof screenKind)}>
                        <option value="vision">Vision</option>
                        <option value="hearing">Hearing</option>
                        <option value="dental">Dental</option>
                        <option value="height_weight">Height &amp; Weight</option>
                        <option value="general">General</option>
                      </select>
                    </div>
                    <div className="med-field">
                      <label className="med-label">Screened On</label>
                      <input className="med-input" type="date" value={screenDate} onChange={(e) => setScreenDate(e.target.value)} required />
                    </div>
                    <div className="med-field">
                      <label className="med-label">Outcome</label>
                      <select className="med-select" value={screenOutcome} onChange={(e) => setScreenOutcome(e.target.value as typeof screenOutcome)}>
                        <option value="normal">Normal</option>
                        <option value="follow_up">Follow-up Needed</option>
                        <option value="referred">Referred</option>
                      </select>
                    </div>
                    <div className="med-field">
                      <label className="med-label">Follow-up Date (req. if follow-up/referred)</label>
                      <input className="med-input" type="date" value={screenFollowUp} onChange={(e) => setScreenFollowUp(e.target.value)} />
                    </div>
                    <div className="med-field med-field-full">
                      <label className="med-label">Clinical Note</label>
                      <input className="med-input" value={screenNote} onChange={(e) => setScreenNote(e.target.value)} />
                    </div>
                    <div className="med-field med-field-full">
                      <label className="med-checkbox-row">
                        <input type="checkbox" checked={screenNotify} onChange={(e) => setScreenNotify(e.target.checked)} />
                        Notify guardians when follow-up or referral is recorded
                      </label>
                    </div>
                    <div className="med-field-full">
                      <button type="submit" className="med-btn med-btn-secondary" disabled={busy}>
                        Record Screening
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : null}

            {tab === "documents" ? (
              <div className="med-grid-2">
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <h3 className="med-card-title med-display">Linked M25 Medical Documents</h3>
                  {documents.length === 0 ? (
                    <MedBanner tone="info">No medical documents linked to this student yet.</MedBanner>
                  ) : (
                    <div className="med-table-wrap">
                      <table className="med-table">
                        <thead>
                          <tr>
                            <th>Document</th>
                            <th>Reference</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {documents.map((d) => (
                            <tr key={d.id}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{d.label || d.doc_kind.replace(/_/g, " ")}</div>
                                <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>{formatMedicalDate(d.created_at)}</div>
                              </td>
                              <td className="med-tabular" style={{ fontSize: "0.76rem" }}>
                                {d.document_ref}
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: "0.4rem" }}>
                                  <button
                                    type="button"
                                    className="med-btn med-btn-secondary med-btn-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(async () => {
                                        const opened = await medicalApi.documents.open(d.id);
                                        setNotice(`Document access audited: ${opened.document_ref}`);
                                      }, `Audited open logged for ${d.document_ref}`)
                                    }
                                  >
                                    Audit &amp; Open
                                  </button>
                                  <button
                                    type="button"
                                    className="med-btn med-btn-secondary med-btn-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(async () => {
                                        await medicalApi.documents.remove(d.id);
                                      }, "Document unlinked from student medical file.")
                                    }
                                    aria-label="Unlink document"
                                  >
                                    <Trash2 size={14} aria-hidden />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <form
                  className="med-form-grid"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      async () => {
                        await medicalApi.student.linkDocument(record.student_id, {
                          doc_kind: docKind,
                          label: docLabel.trim() || undefined,
                          document_ref: docRef.trim(),
                        });
                        setDocLabel("");
                        setDocRef("m25:doc:");
                      },
                      "M25 document linked to student clinical record.",
                    );
                  }}
                >
                  <div className="med-field med-field-full">
                    <h3 className="med-card-title med-display">Link Existing M25 Document</h3>
                  </div>
                  <div className="med-field">
                    <label className="med-label">Document Kind</label>
                    <select className="med-select" value={docKind} onChange={(e) => setDocKind(e.target.value as typeof docKind)}>
                      <option value="medical_certificate">Medical Certificate</option>
                      <option value="prescription">Prescription</option>
                      <option value="vaccination_card">Vaccination Card</option>
                      <option value="consent_form">Consent Form</option>
                      <option value="report">Report</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="med-field">
                    <label className="med-label">Label</label>
                    <input className="med-input" value={docLabel} onChange={(e) => setDocLabel(e.target.value)} placeholder="e.g. Asthma Action Plan 2026" />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">M25 Document Ref (`m25:doc:&lt;uuid&gt;`)</label>
                    <input className="med-input med-tabular" value={docRef} onChange={(e) => setDocRef(e.target.value)} required />
                  </div>
                  <div className="med-field-full">
                    <button type="submit" className="med-btn med-btn-primary" disabled={busy}>
                      Link Document
                    </button>
                  </div>
                </form>
              </div>
            ) : null}

            {tab === "disclosures" ? (
              <div className="med-grid-2">
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <h3 className="med-card-title med-display">External Disclosure Log</h3>
                  {disclosures.length === 0 ? (
                    <MedBanner tone="info">No external medical disclosures recorded for this student.</MedBanner>
                  ) : (
                    <div className="med-table-wrap">
                      <table className="med-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Recipient</th>
                            <th>Categories</th>
                            <th>Purpose</th>
                          </tr>
                        </thead>
                        <tbody>
                          {disclosures.map((ds) => (
                            <tr key={ds.id}>
                              <td className="med-tabular">{formatMedicalDateTime(ds.at)}</td>
                              <td style={{ fontWeight: 600 }}>{ds.recipient}</td>
                              <td>{ds.categories.join(", ")}</td>
                              <td>{ds.purpose}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <form
                  className="med-form-grid"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      async () => {
                        await medicalApi.student.disclose(record.student_id, {
                          recipient: discRecipient.trim(),
                          categories: discCategories,
                          purpose: discPurpose.trim(),
                        });
                        setDiscRecipient("");
                        setDiscPurpose("");
                      },
                      "External disclosure recorded against active data-sharing consent.",
                    );
                  }}
                >
                  <div className="med-field med-field-full">
                    <h3 className="med-card-title med-display">Record External Disclosure</h3>
                    <p className="med-card-desc">
                      Requires an active <code>data_sharing</code> guardian consent naming the recipient.
                    </p>
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Recipient</label>
                    <input className="med-input" value={discRecipient} onChange={(e) => setDiscRecipient(e.target.value)} required placeholder="e.g. City Hospital Emergency" />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Purpose</label>
                    <input className="med-input" value={discPurpose} onChange={(e) => setDiscPurpose(e.target.value)} required placeholder="e.g. Referral for allergy assessment" />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Categories Shared</label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem" }}>
                      {DISCLOSURE_CATS.map((cat) => (
                        <label key={cat} className="med-checkbox-row">
                          <input
                            type="checkbox"
                            checked={discCategories.includes(cat)}
                            onChange={(e) =>
                              setDiscCategories((prev) =>
                                e.target.checked ? [...prev, cat] : prev.filter((c) => c !== cat),
                              )
                            }
                          />
                          {cat}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="med-field-full">
                    <button type="submit" className="med-btn med-btn-primary" disabled={busy || discCategories.length === 0}>
                      Log Disclosure
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </>
  );
}
