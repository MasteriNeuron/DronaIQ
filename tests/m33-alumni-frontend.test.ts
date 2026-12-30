import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AlumniApiError,
  canApproveCampaignClientHint,
  canConfirmContributionClientHint,
  canVerifyProfileClientHint,
  formatDonorDisplay,
  formatPaise,
  isValidContributionReference,
  isValidIndianPhone,
  mapAlumniApiError,
  neutralizeCsvFormula,
  rowsToSafeCsv,
  rupeesToPaise,
  summarizeFundraisingFigures,
} from "../app/admin/(console)/alumni/_lib/api";

const ROOT = process.cwd();
const ALUMNI_DIR = path.join(ROOT, "app", "admin", "(console)", "alumni");

describe("M33 Alumni & Advancement Frontend — Structure & Isolation", () => {
  const expectedFiles = [
    "layout.tsx",
    "_styles/alumni.css",
    "_components/AlumniUI.tsx",
    "_components/AlumniSubNav.tsx",
    "_lib/api.ts",
    "page.tsx",
    "AlumniDashboardConsole.tsx",
    "directory/page.tsx",
    "directory/DirectoryConsole.tsx",
    "profiles/page.tsx",
    "profiles/ProfilesConsole.tsx",
    "groups/page.tsx",
    "groups/GroupsConsole.tsx",
    "mentorship/page.tsx",
    "mentorship/MentorshipConsole.tsx",
    "engagement/page.tsx",
    "engagement/EngagementConsole.tsx",
    "events/page.tsx",
    "events/EventsConsole.tsx",
    "campaigns/page.tsx",
    "campaigns/CampaignsConsole.tsx",
    "donors/page.tsx",
    "donors/DonorsConsole.tsx",
    "documents/page.tsx",
    "documents/DocumentsConsole.tsx",
    "reports/page.tsx",
    "reports/ReportsAuditConsole.tsx",
  ];

  it("contains all 11 M33 screens and 27 frontend files", () => {
    expect(expectedFiles).toHaveLength(27);
    for (const rel of expectedFiles) {
      const fullPath = path.join(ALUMNI_DIR, rel);
      expect(fs.existsSync(fullPath), `Missing M33 file: ${rel}`).toBe(true);
    }
  });

  it("wires all M33 advancement API route families and never exposes the backend cron route", () => {
    const apiSource = fs.readFileSync(path.join(ALUMNI_DIR, "_lib", "api.ts"), "utf8");
    const requiredRoutePatterns = [
      "/api/v1/alumni/dashboard",
      "/api/v1/alumni/reports/",
      "/api/v1/alumni/exports/",
      "/api/v1/alumni/audit",
      "/api/v1/alumni/staff",
      "/api/v1/alumni/profiles",
      "/api/v1/alumni/profiles/from-student/",
      "/decision",
      "/link-user",
      "/attendance",
      "/duplicates",
      "/merge",
      "/archive",
      "/restore",
      "/api/v1/alumni/me",
      "/api/v1/alumni/me/privacy",
      "/api/v1/alumni/me/history",
      "/api/v1/alumni/me/requests",
      "/withdraw",
      "/api/v1/alumni/directory",
      "/api/alumni/directory",
      "/api/v1/alumni/stories",
      "/api/v1/alumni/requests",
      "/api/v1/alumni/groups",
      "/join",
      "/leave",
      "/members",
      "/api/v1/alumni/group-members/",
      "/api/v1/alumni/mentoring/settings",
      "/api/v1/alumni/mentoring/candidates",
      "/api/v1/alumni/mentorships",
      "/respond",
      "/end",
      "/sessions",
      "/api/v1/alumni/opportunities",
      "/signup",
      "/signups",
      "/api/v1/alumni/signups/",
      "/api/v1/alumni/events",
      "/api/v1/alumni/events/proposals",
      "/status",
      "/rsvp",
      "/rsvps",
      "/api/v1/alumni/campaigns",
      "/submit",
      "/publish",
      "/close",
      "/api/v1/alumni/donors",
      "/api/v1/alumni/donors/me",
      "/api/v1/alumni/pledges",
      "/cancel",
      "/api/v1/alumni/contributions",
      "/reverse",
      "/api/v1/alumni/documents",
      "/api/v1/alumni/announcements",
    ];
    for (const pat of requiredRoutePatterns) {
      expect(apiSource, `Missing route wiring: ${pat}`).toContain(pat);
    }

    // Ensure no file in app/admin/(console)/alumni exposes the backend cron endpoint
    const forbiddenCron = "/api/" + "cron/alumni";
    for (const rel of expectedFiles) {
      const content = fs.readFileSync(path.join(ALUMNI_DIR, rel), "utf8");
      expect(content.includes(forbiddenCron), `Forbidden cron route found in ${rel}`).toBe(false);
    }
  });
});

describe("M33 Alumni & Advancement Frontend — Fundraising Honesty & Governance Helpers", () => {
  it("counts ONLY verified contributions as confirmed received money", () => {
    const summary = summarizeFundraisingFigures(
      [
        { amount_paise: 500_000, status: "pledged" },
        { amount_paise: 200_000, status: "cancelled" },
      ],
      [
        { amount_paise: 100_000, status: "verified" },
        { amount_paise: 250_000, status: "reported" },
        { amount_paise: 50_000, status: "reversed" },
        { amount_paise: 150_000, status: "verified" },
      ],
    );

    expect(summary.confirmedReceivedPaise).toBe(250_000);
    expect(summary.reportedUnverifiedPaise).toBe(250_000);
    expect(summary.reversedPaise).toBe(50_000);
    expect(summary.activePledgedPaise).toBe(500_000);
    expect(summary.cancelledPledgedPaise).toBe(200_000);
    expect(summary.verifiedContributionCount).toBe(2);
    expect(summary.reportedContributionCount).toBe(1);
    expect(summary.activePledgeCount).toBe(1);
  });

  it("enforces client-side maker-checker separation of duties hints", () => {
    expect(canVerifyProfileClientHint("user-1", "user-1")).toBe(false);
    expect(canVerifyProfileClientHint("user-1", "user-2")).toBe(true);

    expect(canApproveCampaignClientHint("user-a", "user-a")).toBe(false);
    expect(canApproveCampaignClientHint("user-a", "user-b")).toBe(true);

    expect(canConfirmContributionClientHint("fin-1", "fin-1")).toBe(false);
    expect(canConfirmContributionClientHint("fin-1", "fin-2")).toBe(true);
  });

  it("maps separation-of-duties 403 and conflict 409 API errors clearly", () => {
    expect(mapAlumniApiError(new AlumniApiError("denied", 403, "self_approval"))).toContain("Separation of duties");
    expect(mapAlumniApiError(new AlumniApiError("denied", 403, "self_verification"))).toContain("Separation of duties");
    expect(mapAlumniApiError(new AlumniApiError("denied", 403, "self_decision"))).toContain("Separation of duties");
    expect(mapAlumniApiError(new AlumniApiError("version mismatch", 409, "version_conflict"))).toContain("Refresh");
    expect(mapAlumniApiError(new AlumniApiError("contribution must be verified for acknowledgement", 409, "conflict"))).toContain(
      "finance-verified contribution",
    );
  });

  it("respects donor recognition preferences (named, class_only, anonymous)", () => {
    expect(
      formatDonorDisplay({ display_name: "Ananya Rao", passing_year: 2012, recognition_preference: "named" }),
    ).toBe("Ananya Rao");
    expect(
      formatDonorDisplay({ display_name: "Ananya Rao", passing_year: 2012, recognition_preference: "class_only" }),
    ).toBe("Alumnus/Alumna — Class of 2012");
    expect(
      formatDonorDisplay({ display_name: "Ananya Rao", passing_year: 2012, recognition_preference: "anonymous" }),
    ).toBe("Anonymous Donor");
  });

  it("validates offline contribution references and Indian +91 phones strictly", () => {
    expect(isValidContributionReference("UTR20261223-001")).toBe(true);
    expect(isValidContributionReference("AB12")).toBe(true);
    expect(isValidContributionReference("123")).toBe(false);
    expect(isValidContributionReference("user@upi")).toBe(false);
    expect(isValidContributionReference("4111 1111 1111 1111")).toBe(false);

    expect(isValidIndianPhone("+919876543210")).toBe(true);
    expect(isValidIndianPhone("9876543210")).toBe(false);
    expect(isValidIndianPhone("+915876543210")).toBe(false);
  });

  it("formats paise to INR and neutralizes CSV formula injection", () => {
    expect(rupeesToPaise("1250.50")).toBe(125_050);
    expect(formatPaise(125_050)).toContain("1,250.50");

    expect(neutralizeCsvFormula("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(neutralizeCsvFormula("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(neutralizeCsvFormula("-2+3")).toBe("'-2+3");
    expect(neutralizeCsvFormula("@evil")).toBe("'@evil");

    const csv = rowsToSafeCsv([
      { donor: "=HYPERLINK(\"http://bad\")", amount: "1000" },
      { donor: "Meera, Nair", amount: "2000" },
    ]);
    expect(csv).toContain("\"'=HYPERLINK(\"\"http://bad\"\")\"");
    expect(csv).toContain("\"Meera, Nair\"");
  });
});
