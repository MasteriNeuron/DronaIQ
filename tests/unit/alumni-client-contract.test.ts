import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodTypeAny } from "zod";
import {
  alumniApi,
  normalizeAudit,
  normalizeCampaign,
  normalizeCandidate,
  normalizeContribution,
  normalizeDonor,
  normalizeEvent,
  normalizeGroup,
  normalizeGroupMember,
  normalizeMentorship,
  normalizeOpportunity,
  normalizePledge,
  normalizeRequest,
} from "@/app/admin/(console)/alumni/_lib/api";
import * as S from "@/lib/modules/alumni/advancement/schemas";

/**
 * The alumni console talks to strict server schemas (an unknown field is a 400). These tests run every
 * client call with the values the pages really send, capture the request, and parse it with the same schema
 * the route uses. A drift between page and server shows up here, not in front of a school.
 */
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

type Captured = { url: string; method: string; body: unknown; key: string | undefined };
let calls: Captured[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        key: headers["Idempotency-Key"],
      });
      return new Response(JSON.stringify({ ok: true, data: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const query = (url: string): Record<string, string> => Object.fromEntries(new URL(url, "http://x").searchParams.entries());
const last = (): Captured => calls[calls.length - 1]!;

/** Parses what the last call sent (body for writes, query for reads) with the server schema. */
function expectAccepted(schema: ZodTypeAny, from: "body" | "query" = "body") {
  const c = last();
  const input = from === "body" ? c.body : query(c.url);
  const out = schema.safeParse(input);
  expect(out.success, JSON.stringify(out.success ? "" : out.error.issues) + " for " + c.method + " " + c.url + " " + JSON.stringify(input)).toBe(true);
}

describe("reads send only what the server's query schema accepts", () => {
  it("profiles, directory, requests, groups, events, campaigns, opportunities, mentorships, donors", async () => {
    await alumniApi.listProfiles({ q: "asha", status: "verified", passing_year: "2014", limit: 25, offset: 0 });
    expectAccepted(S.profilesQuery, "query");
    await alumniApi.listProfiles({ status: "archived" });
    expectAccepted(S.profilesQuery, "query");
    await alumniApi.getAlumniDirectory({ q: "asha", passing_year: "2014" });
    expectAccepted(S.directoryQuery, "query");
    await alumniApi.listRequests({ status: "pending" });
    expectAccepted(S.requestsQuery, "query");
    await alumniApi.listGroups({ category: "batch" });
    expectAccepted(S.groupsQuery, "query");
    await alumniApi.listGroups();
    expectAccepted(S.groupsQuery, "query");
    await alumniApi.listEvents({ status: "open" });
    expectAccepted(S.eventsQuery, "query");
    await alumniApi.listCampaigns({ status: "published" });
    expectAccepted(S.campaignsQuery, "query");
    await alumniApi.listOpportunities({ status: "open" });
    expectAccepted(S.opportunitiesQuery, "query");
    await alumniApi.listMentorships({ status: "active" });
    expectAccepted(S.mentorshipsQuery, "query");
    await alumniApi.listDonors({ limit: 50, offset: 0 });
    expectAccepted(S.donorsQuery, "query");
    await alumniApi.getStories({ limit: 10 });
    expectAccepted(S.storiesQuery, "query");
  });

  it("the directory page never sends a sort the server refuses", async () => {
    await alumniApi.listProfiles({ q: "a", sort: "name" } as never);
    expect(query(last().url)).not.toHaveProperty("sort");
  });

  it("mentoring candidates, pledges, contributions, documents, reports, audit and dashboard", async () => {
    await alumniApi.listMentoringCandidates({ role: "mentor", topic: "careers" });
    expectAccepted(S.candidatesQuery, "query");
    await alumniApi.listPledges({ campaign_id: A, status: "pledged" });
    expectAccepted(S.pledgesQuery, "query");
    await alumniApi.listContributions({ campaign_id: A, state: "verified", limit: 50, offset: 0 });
    expectAccepted(S.contributionsQuery, "query");
    await alumniApi.listDocuments({ ref_type: "campaign", ref_id: A });
    expectAccepted(S.documentsQuery, "query");
    await alumniApi.getDashboard({ campus_id: A, from: "2026-01-01", to: "2026-12-31" });
    expectAccepted(S.reportQuery, "query");
    await alumniApi.getAudit({ action: "export", limit: 50 });
    expectAccepted(S.auditQuery, "query");
  });

  it("the ledger loads pledges and contributions per campaign, each with the campaign id", async () => {
    await alumniApi.loadLedger([{ id: A, title: "Scholarship" }, { id: B, title: "Library" }]);
    const urls = calls.map((c) => c.url);
    expect(urls.filter((u) => u.includes("/pledges?campaign_id=" + A))).toHaveLength(1);
    expect(urls.filter((u) => u.includes("/contributions?campaign_id=" + B))).toHaveLength(1);
  });
});

describe("writes send what the server's body schema accepts", () => {
  it("profiles", async () => {
    await alumniApi.createProfile({ full_name: "Asha Rao", passing_year: 2014, programme: "Science", email: "asha@example.com" });
    expectAccepted(S.profileCreate);
    await alumniApi.updateProfile(A, { expected_version: 2, city: "Pune", employer: "Infosys", job_title: "Engineer" });
    expectAccepted(S.profileUpdate);
    expect(last().body).toMatchObject({ organisation: "Infosys", designation: "Engineer" });
    await alumniApi.decideProfile(A, { decision: "verify" });
    expectAccepted(S.decide);
    expect(last().body).toMatchObject({ approve: true });
    await alumniApi.decideProfile(A, { decision: "reject", reason: "Not a former student" });
    expect(last().body).toMatchObject({ approve: false, note: "Not a former student" });
    expectAccepted(S.decide);
    await alumniApi.mergeProfiles(A, { target_profile_id: B, reason: "Same person" });
    expectAccepted(S.merge);
    expect(last().url).toContain(`/profiles/${B}/merge`);
    await alumniApi.archiveProfile(A, { reason: "Asked to be removed", redact: true });
    expectAccepted(S.archive);
    await alumniApi.addAttendance(A, { programme: "Science", from_year: 2008, to_year: 2014 } as never);
    expectAccepted(S.attendanceSave);
    await alumniApi.linkUser(A, { user_id: B });
    expectAccepted(S.linkUser);
  });

  it("self-service: profile, privacy, request", async () => {
    await alumniApi.updateMe({ city: "Pune", organisation: "Infosys", designation: "Engineer" });
    expectAccepted(S.meUpdate);
    await alumniApi.updateMyPrivacy({ directory_consent: true, show_graduation: true, show_employment: false, show_city: true, comms_consent: true });
    expectAccepted(S.privacySet);
    await alumniApi.submitMyRequest({ kind: "career_update", title: "New role", summary: "Joined a start-up" });
    expectAccepted(S.requestSubmit);
    expect(last().key).toBeTruthy();
  });

  it("requests, groups and membership", async () => {
    await alumniApi.decideRequest(A, { decision: "approve", publish: true });
    expectAccepted(S.requestDecide);
    await alumniApi.decideRequest(A, { decision: "reject", reason: "Cannot verify" });
    expectAccepted(S.requestDecide);
    await alumniApi.createGroup({ name: "Class of 2014", category: "batch", description: "Reunion group", join_policy: "approval" });
    expectAccepted(S.groupSave);
    expect((last().body as { code: string }).code).toMatch(/^[a-z0-9][a-z0-9_-]{1,39}$/);
    await alumniApi.updateGroupMemberRole(A, { profile_id: B, role: "moderator" });
    expectAccepted(S.memberSet);
    await alumniApi.decideGroupMember(A, { decision: "approve" });
    expectAccepted(S.memberDecide);
  });

  it("mentoring", async () => {
    await alumniApi.updateMentoringSettings({ can_mentor: true, seeks_mentor: false, topics: ["careers"], consent_to_match: true } as never);
    expectAccepted(S.mentoringSet);
    await alumniApi.createMentorship({ mentor_profile_id: A, topic: "Careers in design", note: "Would value your advice" });
    expectAccepted(S.mentorshipRequest);
    expect(last().key).toBeTruthy();
    await alumniApi.respondMentorship(A, { decision: "accept", share_contact: true });
    expectAccepted(S.mentorshipRespond);
    await alumniApi.endMentorship(A, { outcome: "achieved" });
    expectAccepted(S.mentorshipEnd);
    await alumniApi.logMentorshipSession(A, { session_date: "2026-12-01", duration_minutes: 45, notes: "Portfolio review" });
    expectAccepted(S.mentorSession);
  });

  it("volunteering and events", async () => {
    await alumniApi.createOpportunity({ title: "Career day talk", description: "Talk to Class 12", event_date: "2027-02-01", slots: 5 });
    expectAccepted(S.opportunitySave);
    await alumniApi.decideVolunteerSignup(A, { decision: "complete", hours_logged: 3 });
    expectAccepted(S.signupDecide);
    await alumniApi.createEvent({ title: "Annual reunion", starts_at: "2027-03-01T10:00:00+05:30", venue: "School hall", capacity: 200 });
    expectAccepted(S.eventSave);
    await alumniApi.proposeEvent({ title: "Batch meetup", starts_at: "2027-03-01T10:00:00+05:30", venue: "Cafe", m24_event_id: A });
    expectAccepted(S.eventPropose);
    await alumniApi.decideEventProposal(A, { decision: "approve" });
    expectAccepted(S.decide);
    await alumniApi.changeEventStatus(A, { status: "closed", reason: "Enough registrations" });
    expectAccepted(S.eventStatus);
    await alumniApi.rsvpEvent(A, { status: "going", guest_count: 1 });
    expectAccepted(S.rsvp);
    await alumniApi.markEventAttendance(A, { profile_id: B, attended: true });
    expectAccepted(S.attendMark);
  });

  it("fundraising: campaigns, donors, pledges, contributions", async () => {
    await alumniApi.createCampaign({
      title: "Library fund",
      category: "library_lab",
      restriction: "restricted",
      goal_paise: 5_000_000,
      starts_on: "2027-01-01",
      ends_on: "2027-06-30",
    });
    expectAccepted(S.campaignSave);
    expect(last().key).toBeTruthy();
    await alumniApi.decideCampaign(A, { decision: "approve" });
    expectAccepted(S.decide);
    await alumniApi.closeCampaign(A, { status: "closed", reason: "Goal reached" });
    expectAccepted(S.campaignClose);
    await alumniApi.createDonor({ organisation_name: "Rao Trust", recognition_preference: "named" });
    expectAccepted(S.donorSave);
    await alumniApi.updateMyDonorPreference({ recognition_preference: "anonymous" });
    expectAccepted(S.donorSet);
    await alumniApi.createPledge({ campaign_id: A, donor_id: B, amount_paise: 100_000, frequency: "once" });
    expectAccepted(S.pledgeCreate);
    await alumniApi.cancelPledge(A, { reason: "Donor asked to cancel" });
    expectAccepted(S.pledgeCancel);
    await alumniApi.recordContribution({
      campaign_id: A,
      amount_paise: 100_000,
      channel: "bank_transfer",
      reference: "UTR12345678",
      received_on: "2026-12-10",
    } as never);
    expectAccepted(S.contributionRecord);
    expect(last().key).toBeTruthy();
    await alumniApi.decideContribution(A, { decision: "verify" });
    expectAccepted(S.contributionDecide);
    await alumniApi.reverseContribution(A, { reason: "Entered twice" });
    expectAccepted(S.contributionReverse);
  });

  it("documents and announcements", async () => {
    await alumniApi.linkDocument({ ref_type: "campaign", ref_id: A, document_id: B, kind: "campaign_doc" });
    expectAccepted(S.documentLink);
    await alumniApi.queueAnnouncement({ kind: "newsletter", title: "Year in review", body: "Thank you for your support.", audience: "all" } as never);
    expectAccepted(S.announce);
    expect(last().key).toBeTruthy();
  });
});

describe("rows from the server are reshaped for the pages", () => {
  it("campaign: dates and money totals are lifted out of the server's nesting", () => {
    const row = normalizeCampaign({ id: A, title: "Library", category: "library_lab", starts_on: "2027-01-01", ends_on: "2027-06-30", goal_paise: 100, progress: { received_paise: 40, percent_received: 40 } });
    expect(row).toMatchObject({ starts_at: "2027-01-01", ends_at: "2027-06-30", received_paise: 40, purpose: "Library lab" });
  });
  it("donor, pledge and contribution", () => {
    expect(normalizeDonor({ id: A, name: "Rao Trust", recognition: "named", pledged_paise: 5, received_paise: 2 })).toMatchObject({ id: A });
    expect(normalizePledge({ id: A, donor: { name: "Rao Trust" }, total_committed_paise: 7 }, { id: B, title: "Library" })).toMatchObject({ id: A });
    expect(normalizeContribution({ id: A, state: "verified", method: "upi" }, { id: B, title: "Library" })).toMatchObject({ status: "verified", channel: "upi" });
  });
  it("group, group member, candidate, mentorship", () => {
    expect(normalizeGroup({ id: A, name: "Class of 2014", kind: "batch", batch_year: 2014, my_status: "active" })).toMatchObject({ category: "batch", passing_year: 2014, is_member: true });
    expect(normalizeGroup({ id: A, name: "G", kind: "region", my_status: null })).toMatchObject({ is_member: false });
    expect(normalizeGroupMember({ member_id: A, profile_id: B, full_name: "Asha", role: "member", status: "active" })).toMatchObject({ id: A, profile_id: B });
    expect(normalizeCandidate({ id: A, full_name: "Asha", organisation: "Infosys", designation: "Engineer" })).toMatchObject({ profile_id: A, employer: "Infosys", job_title: "Engineer" });
    expect(normalizeMentorship({ id: A, mentor: "Asha", mentee: "Ravi" })).toMatchObject({ mentor_name: "Asha", mentee_name: "Ravi" });
  });
  it("opportunity, event, request, audit", () => {
    expect(normalizeOpportunity({ id: A, title: "Talk", status: "open", starts_on: "2027-02-01", capacity: 5, taken: 2 })).toMatchObject({ event_date: "2027-02-01", slots: 5, signup_count: 2 });
    expect(normalizeEvent({ id: A, title: "Reunion", status: "open", seats_taken: 12, my_rsvp: { status: "going" } })).toMatchObject({ rsvp_going_count: 12, my_rsvp_status: "going" });
    expect(normalizeRequest({ id: A, kind: "career_update", status: "pending", payload: { title: "New role", summary: "Joined" }, profile: { id: B, full_name: "Asha" } })).toMatchObject({ profile_id: B, alumni_name: "Asha", title: "New role", summary: "Joined" });
    expect(normalizeAudit({ id: A, action: "export", occurred_at: "2026-12-01T00:00:00Z", ref_type: "profile", ref_id: B, meta: { a: 1 } })).toMatchObject({ created_at: "2026-12-01T00:00:00Z", entity_type: "profile", entity_id: B, metadata: { a: 1 } });
  });
});
