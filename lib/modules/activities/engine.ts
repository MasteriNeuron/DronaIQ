// ---------------------------------------------------------------------------
// House leaderboard aggregator
// ---------------------------------------------------------------------------

export interface HouseProfile {
  id: string;
  name: string;
  color_hex: string;
  motto?: string | null;
}

export interface HousePointEntry {
  house_id: string;
  points: number;
}

export interface RankedHouseStanding {
  rank: number;
  house_id: string;
  name: string;
  color_hex: string;
  total_points: number;
  entries_count: number;
}

/**
 * Aggregates net house points and ranks houses descending by score.
 * Ties receive identical `rank` (standard competition ranking: 1, 1, 3) and are
 * ordered deterministically by house `name` ascending.
 */
export function computeHouseLeaderboard(params: {
  houses: readonly HouseProfile[];
  ledgerEntries: readonly HousePointEntry[];
}): RankedHouseStanding[] {
  const totals = new Map<string, { points: number; count: number }>();
  for (const h of params.houses) {
    totals.set(h.id, { points: 0, count: 0 });
  }

  for (const entry of params.ledgerEntries) {
    const bucket = totals.get(entry.house_id);
    if (!bucket) continue;
    bucket.points += entry.points;
    bucket.count += 1;
  }

  const sorted = params.houses
    .map((h) => {
      const stats = totals.get(h.id) ?? { points: 0, count: 0 };
      return {
        house_id: h.id,
        name: h.name,
        color_hex: h.color_hex,
        total_points: stats.points,
        entries_count: stats.count,
      };
    })
    .sort((a, b) => {
      if (b.total_points !== a.total_points) {
        return b.total_points - a.total_points;
      }
      return a.name.localeCompare(b.name);
    });

  let currentRank = 0;
  let lastScore: number | null = null;

  return sorted.map((row, idx) => {
    if (lastScore === null || row.total_points !== lastScore) {
      currentRank = idx + 1;
      lastScore = row.total_points;
    }
    return {
      rank: currentRank,
      ...row,
    };
  });
}

// ---------------------------------------------------------------------------
// Club capacity guard
// ---------------------------------------------------------------------------

export function checkClubCapacity(params: {
  isActive: boolean;
  maxMembers: number | null | undefined;
  currentMemberCount: number;
}): { ok: true } | { ok: false; reason: string } {
  if (!params.isActive) {
    return { ok: false, reason: "Club is inactive and not accepting members" };
  }
  if (params.maxMembers != null && params.currentMemberCount >= params.maxMembers) {
    return {
      ok: false,
      reason: `Club has reached maximum capacity (${params.currentMemberCount}/${params.maxMembers})`,
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Event date validation & participation summary
// ---------------------------------------------------------------------------

export function validateEventDateRange(
  startsOn: string,
  endsOn: string,
): { valid: true } | { valid: false; reason: string } {
  const startMs = Date.parse(`${startsOn}T00:00:00Z`);
  const endMs = Date.parse(`${endsOn}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { valid: false, reason: "Invalid event starts_on or ends_on date" };
  }
  if (endMs < startMs) {
    return { valid: false, reason: "Event ends_on must be on or after starts_on" };
  }
  return { valid: true };
}

export interface EventParticipationInput {
  student_id: string;
  house_id?: string | null;
  position_awarded?: string | null;
}

export function summarizeEventParticipations(
  participations: readonly EventParticipationInput[],
) {
  const byPosition: Record<string, number> = {};
  const byHouse: Record<string, number> = {};

  for (const p of participations) {
    const pos = p.position_awarded ?? "participant";
    byPosition[pos] = (byPosition[pos] ?? 0) + 1;
    if (p.house_id) {
      byHouse[p.house_id] = (byHouse[p.house_id] ?? 0) + 1;
    }
  }

  return {
    total_participants: participations.length,
    by_position: byPosition,
    by_house: byHouse,
  };
}
