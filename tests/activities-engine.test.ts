import { describe, expect, it } from "vitest";
import {
  checkClubCapacity,
  computeHouseLeaderboard,
  summarizeEventParticipations,
  validateEventDateRange,
} from "@/lib/modules/activities/engine";

describe("activities engine", () => {
  it("ranks house leaderboard accurately with deterministic tie-breaking", () => {
    const houses = [
      { id: "h-red", name: "Shivaji", color_hex: "#E11D48" },
      { id: "h-blue", name: "Ashoka", color_hex: "#2563EB" },
      { id: "h-green", name: "Tagore", color_hex: "#16A34A" },
      { id: "h-yellow", name: "Raman", color_hex: "#CA8A04" },
    ];

    const ledgerEntries = [
      { house_id: "h-red", points: 50 },
      { house_id: "h-red", points: -10 }, // net 40
      { house_id: "h-blue", points: 40 }, // net 40 (tied with Shivaji -> Ashoka sorts before Shivaji)
      { house_id: "h-green", points: 65 }, // net 65 -> rank 1
      { house_id: "h-yellow", points: 25 }, // net 25 -> rank 4
    ];

    const leaderboard = computeHouseLeaderboard({ houses, ledgerEntries });
    expect(leaderboard.map((r) => [r.rank, r.name, r.total_points])).toEqual([
      [1, "Tagore", 65],
      [2, "Ashoka", 40],
      [2, "Shivaji", 40],
      [4, "Raman", 25],
    ]);
  });

  it("enforces club capacity and active status", () => {
    expect(
      checkClubCapacity({ isActive: false, maxMembers: 30, currentMemberCount: 5 }).ok,
    ).toBe(false);

    expect(
      checkClubCapacity({ isActive: true, maxMembers: 20, currentMemberCount: 20 }).ok,
    ).toBe(false);

    expect(
      checkClubCapacity({ isActive: true, maxMembers: 20, currentMemberCount: 19 }).ok,
    ).toBe(true);

    expect(
      checkClubCapacity({ isActive: true, maxMembers: null, currentMemberCount: 100 }).ok,
    ).toBe(true);
  });

  it("validates event date ranges and summarizes participations", () => {
    expect(validateEventDateRange("2026-12-01", "2026-12-03").valid).toBe(true);
    expect(validateEventDateRange("2026-12-05", "2026-12-03").valid).toBe(false);

    const summary = summarizeEventParticipations([
      { student_id: "s1", house_id: "h1", position_awarded: "first" },
      { student_id: "s2", house_id: "h1", position_awarded: "participant" },
      { student_id: "s3", house_id: "h2", position_awarded: "second" },
    ]);

    expect(summary.total_participants).toBe(3);
    expect(summary.by_position).toEqual({ first: 1, participant: 1, second: 1 });
    expect(summary.by_house).toEqual({ h1: 2, h2: 1 });
  });
});
