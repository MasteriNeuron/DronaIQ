import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  attendanceCorrectSchema,
  billingCreateSchema,
  billingRefundRequestSchema,
  checkoutSchema,
  enrolSchema,
  notifyProgrammeSchema,
  pickupAuthSaveSchema,
  programmeSaveSchema,
} from "@/lib/modules/extended-day/schemas";
import { csvCell, extError, extResult, toSafeCsv } from "@/lib/modules/extended-day/http";
import { RpcError } from "@/lib/db/rpc";
import { formatInr, formatLabel, formatTime, makeIdempotencyKey } from "@/app/admin/(console)/extended-day/_lib/api";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("M35 Extended Day & Clubs — Unit & Safety Tests", () => {
  it("validates programmeSaveSchema and rejects invalid date or capacity", () => {
    const ok = programmeSaveSchema.safeParse({
      campus_id: UUID_1,
      code: "ASC-01",
      title: "After-School Robotics",
      category: "after_school",
      capacity: 20,
      starts_on: "2026-09-01",
      ends_on: "2026-12-15",
    });
    expect(ok.success).toBe(true);

    const bad = programmeSaveSchema.safeParse({
      campus_id: UUID_1,
      code: "A",
      title: "After-School Robotics",
      category: "after_school",
      capacity: 0,
      starts_on: "09-01-2026",
      ends_on: "2026-12-15",
    });
    expect(bad.success).toBe(false);
  });

  it("enforces idempotency_key on enrolSchema and UUID-only pickup references on checkoutSchema", () => {
    expect(
      enrolSchema.safeParse({
        programme_id: UUID_1,
        student_id: UUID_2,
        idempotency_key: "short",
      }).success,
    ).toBe(false);

    const parsedCheckout = checkoutSchema.parse({
      session_id: UUID_1,
      student_id: UUID_2,
      authorisation_id: UUID_3,
      verification_method: "guardian_id_check",
      id_last4: "4321",
      idempotency_key: "checkout-key-001",
      // Arbitrary unverified free-text pickup name must be stripped by Zod
      picked_up_by_name: "Random Stranger",
    });
    expect("picked_up_by_name" in parsedCheckout).toBe(false);
    expect(parsedCheckout.authorisation_id).toBe(UUID_3);
  });

  it("validates attendance correction, pickup auth, billing, refund, and notifications schemas", () => {
    expect(attendanceCorrectSchema.safeParse({ status: "present", reason: "ok" }).success).toBe(false);
    expect(
      attendanceCorrectSchema.safeParse({ status: "present", reason: "Arrived with teacher from bus" }).success,
    ).toBe(true);

    expect(
      pickupAuthSaveSchema.safeParse({
        student_id: UUID_1,
        campus_id: UUID_2,
        person_name: "Meera Sharma",
        relationship: "Aunt",
        restricted: false,
      }).success,
    ).toBe(true);

    expect(
      billingCreateSchema.safeParse({
        enrolment_id: UUID_1,
        gross_paise: 250000,
        discount_paise: 50000,
        concession_reason: "Sibling concession",
      }).success,
    ).toBe(true);

    expect(billingRefundRequestSchema.safeParse({ reason: "no" }).success).toBe(false);
    expect(billingRefundRequestSchema.safeParse({ reason: "Mid-term withdrawal" }).success).toBe(true);

    expect(
      notifyProgrammeSchema.safeParse({
        programme_id: UUID_1,
        kind: "pickup_reminder",
        title: "Pickup at Gate B",
        body: "Today's robotics session concludes at 17:00 at Gate B.",
      }).success,
    ).toBe(true);
  });

  it("neutralises CSV formula injection characters cleanly", () => {
    expect(csvCell("=CMD|' /C calc'!A0")).toBe("\"'=CMD|' /C calc'!A0\"");
    expect(csvCell("+1+1")).toBe("\"'+1+1\"");
    expect(csvCell("-2+3")).toBe("\"'-2+3\"");
    expect(csvCell("@SUM(A1:A2)")).toBe("\"'@SUM(A1:A2)\"");
    expect(csvCell("\tmalicious")).toBe("\"'\tmalicious\"");
    expect(csvCell('He said "Hi"')).toBe('"He said ""Hi"""');
    expect(csvCell(null)).toBe('""');

    const csv = toSafeCsv(["name", "note"], [{ name: "=Evil", note: "Safe" }]);
    expect(csv).toBe('"name","note"\r\n"\'=Evil","Safe"');
  });

  it("maps denied RPC payloads and PostgreSQL RpcError codes to accurate HTTP statuses", async () => {
    const deniedRes = extResult({ denied: "restricted_pickup_blocked" });
    expect(deniedRes.status).toBe(403);
    expect(await deniedRes.json()).toEqual({ denied: "restricted_pickup_blocked" });

    const okRes = extResult({ ok: true }, 201);
    expect(okRes.status).toBe(201);

    expect(extError(new RpcError("fn", "42501", "forbidden")).status).toBe(403);
    expect(extError(new RpcError("fn", "P0404", "missing")).status).toBe(404);
    expect(extError(new RpcError("fn", "P0409", "conflict")).status).toBe(409);
    expect(extError(new RpcError("fn", "23505", "dup")).status).toBe(409);
    expect(extError(new RpcError("fn", "22023", "invalid")).status).toBe(400);
  });

  it("formats INR paise, labels, times, and idempotency keys consistently", () => {
    expect(formatInr(250000)).toContain("2,500.00");
    expect(formatInr(null)).toContain("0.00");
    expect(formatLabel("refund_approved")).toBe("Refund Approved");
    expect(formatTime("16:30:00")).toBe("16:30");
    const key = makeIdempotencyKey("ext-test");
    expect(key.startsWith("ext-test-")).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(12);
  });

  it("verifies M35 frontend screens contain zero clinical diagnosis fields and zero free-text pickup bypass", () => {
    const adminDir = path.resolve(process.cwd(), "app/admin/(console)/extended-day");
    const checkInOutSrc =
      fs.readFileSync(path.join(adminDir, "check-in-out/page.tsx"), "utf8") +
      "\n" +
      fs.readFileSync(path.join(adminDir, "_components/CheckInOutClient.tsx"), "utf8");
    const attendanceSrc =
      fs.readFileSync(path.join(adminDir, "attendance/page.tsx"), "utf8") +
      "\n" +
      fs.readFileSync(path.join(adminDir, "_components/AttendanceRollCallClient.tsx"), "utf8");

    expect(checkInOutSrc).toContain("authorisation_id: selectedAuthId");
    expect(checkInOutSrc).not.toMatch(/picked_up_by_name\s*:/);
    expect(attendanceSrc).not.toMatch(/diagnosis_text|clinical_notes|safeguarding_concern/i);
  });
});
