import type { AssetStatus } from "./schemas";

// ---------------------------------------------------------------------------
// Depreciation calculators (integer paise, never negative)
// ---------------------------------------------------------------------------

export type DepreciationMethod = "SLM" | "WDV";

export interface DepreciationResult {
  method: DepreciationMethod;
  purchase_cost_paise: number;
  depreciation_rate_bps: number;
  years_elapsed: number;
  accumulated_depreciation_paise: number;
  book_value_paise: number;
}

/**
 * Straight-Line Method (SLM) depreciation in integer paise.
 * Annual depreciation = `cost * (rateBps / 10000)`. Always floors cleanly at `0`.
 */
export function calculateSlmDepreciation(params: {
  purchaseCostPaise: number;
  depreciationRateBps: number;
  yearsElapsed: number;
}): DepreciationResult {
  const cost = Math.max(0, Math.round(params.purchaseCostPaise));
  const rateBps = Math.max(0, Math.min(10_000, Math.round(params.depreciationRateBps)));
  const years = Math.max(0, params.yearsElapsed);

  const rawDep = Math.round((cost * rateBps * years) / 10_000);
  const accumulated = Math.min(cost, Math.max(0, rawDep));
  const bookValue = Math.max(0, cost - accumulated);

  return {
    method: "SLM",
    purchase_cost_paise: cost,
    depreciation_rate_bps: rateBps,
    years_elapsed: years,
    accumulated_depreciation_paise: accumulated,
    book_value_paise: bookValue,
  };
}

/**
 * Written-Down Value (WDV) depreciation in integer paise.
 * Compounds annually in integer paise (`book -= Math.round(book * rateBps / 10000)`),
 * with pro-rata step for any fractional remainder year. Always floors cleanly at `0`.
 */
export function calculateWdvDepreciation(params: {
  purchaseCostPaise: number;
  depreciationRateBps: number;
  yearsElapsed: number;
}): DepreciationResult {
  const cost = Math.max(0, Math.round(params.purchaseCostPaise));
  const rateBps = Math.max(0, Math.min(10_000, Math.round(params.depreciationRateBps)));
  const years = Math.max(0, params.yearsElapsed);

  let book = cost;
  const fullYears = Math.floor(years);
  const fractionalYear = years - fullYears;

  for (let i = 0; i < fullYears; i += 1) {
    if (book <= 0) break;
    const step = Math.round((book * rateBps) / 10_000);
    book = Math.max(0, book - step);
  }

  if (fractionalYear > 0 && book > 0) {
    const partialStep = Math.round((book * rateBps * fractionalYear) / 10_000);
    book = Math.max(0, book - partialStep);
  }

  const accumulated = Math.max(0, cost - book);
  return {
    method: "WDV",
    purchase_cost_paise: cost,
    depreciation_rate_bps: rateBps,
    years_elapsed: years,
    accumulated_depreciation_paise: accumulated,
    book_value_paise: book,
  };
}

export function computeElapsedYearsFromDates(
  purchaseDateYmd: string | null | undefined,
  asOf: Date = new Date(),
): number {
  if (!purchaseDateYmd) return 0;
  const purchased = new Date(`${purchaseDateYmd}T00:00:00Z`);
  if (Number.isNaN(purchased.getTime())) return 0;
  const diffMs = asOf.getTime() - purchased.getTime();
  if (diffMs <= 0) return 0;
  return diffMs / (365.25 * 24 * 60 * 60 * 1000);
}

export function computeAssetBookValue(params: {
  purchaseCostPaise: number;
  depreciationRateBps: number;
  purchaseDate: string | null | undefined;
  method: DepreciationMethod;
  asOf?: Date;
}): DepreciationResult {
  const yearsElapsed = computeElapsedYearsFromDates(params.purchaseDate, params.asOf);
  if (params.method === "SLM") {
    return calculateSlmDepreciation({
      purchaseCostPaise: params.purchaseCostPaise,
      depreciationRateBps: params.depreciationRateBps,
      yearsElapsed,
    });
  }
  return calculateWdvDepreciation({
    purchaseCostPaise: params.purchaseCostPaise,
    depreciationRateBps: params.depreciationRateBps,
    yearsElapsed,
  });
}

// ---------------------------------------------------------------------------
// Warranty & AMC expiry radar
// ---------------------------------------------------------------------------

export type ExpiryState = "none" | "ok" | "expiring_within_30_days" | "expired";

export interface ExpiryEvaluation {
  state: ExpiryState;
  days_remaining: number | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function evaluateExpiryRadar(
  expiryDateYmd: string | null | undefined,
  asOf: Date = new Date(),
  windowDays = 30,
): ExpiryEvaluation {
  if (!expiryDateYmd) {
    return { state: "none", days_remaining: null };
  }
  const expiryMs = Date.parse(`${expiryDateYmd}T00:00:00Z`);
  if (Number.isNaN(expiryMs)) {
    return { state: "none", days_remaining: null };
  }
  const todayUtcMs = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const daysRemaining = Math.floor((expiryMs - todayUtcMs) / MS_PER_DAY);

  if (daysRemaining < 0) {
    return { state: "expired", days_remaining: daysRemaining };
  }
  if (daysRemaining <= windowDays) {
    return { state: "expiring_within_30_days", days_remaining: daysRemaining };
  }
  return { state: "ok", days_remaining: daysRemaining };
}

export interface AssetAlertRecord {
  id: string;
  asset_tag: string;
  name: string;
  status: AssetStatus | string;
  warranty_expires_on: string | null;
  amc_expires_on: string | null;
}

export interface MaintenanceAlertRecord {
  id: string;
  asset_id: string;
  maintenance_type: string;
  status: string;
  reported_on: string;
}

export interface AssetAlertsSummary {
  warranty_alerts: Array<{
    asset_id: string;
    asset_tag: string;
    name: string;
    expires_on: string;
    state: "expiring_within_30_days" | "expired";
    days_remaining: number;
  }>;
  amc_alerts: Array<{
    asset_id: string;
    asset_tag: string;
    name: string;
    expires_on: string;
    state: "expiring_within_30_days" | "expired";
    days_remaining: number;
  }>;
  pending_disposals: AssetAlertRecord[];
  open_maintenance: MaintenanceAlertRecord[];
}

export function buildAssetAlerts(params: {
  assets: readonly AssetAlertRecord[];
  maintenanceLogs: readonly MaintenanceAlertRecord[];
  asOf?: Date;
  windowDays?: number;
}): AssetAlertsSummary {
  const asOf = params.asOf ?? new Date();
  const windowDays = params.windowDays ?? 30;

  const warrantyAlerts: AssetAlertsSummary["warranty_alerts"] = [];
  const amcAlerts: AssetAlertsSummary["amc_alerts"] = [];
  const pendingDisposals: AssetAlertRecord[] = [];

  for (const asset of params.assets) {
    if (asset.status === "disposal_pending") {
      pendingDisposals.push(asset);
    }
    if (asset.status === "disposed") continue;

    const wEval = evaluateExpiryRadar(asset.warranty_expires_on, asOf, windowDays);
    if (
      (wEval.state === "expiring_within_30_days" || wEval.state === "expired") &&
      asset.warranty_expires_on &&
      wEval.days_remaining !== null
    ) {
      warrantyAlerts.push({
        asset_id: asset.id,
        asset_tag: asset.asset_tag,
        name: asset.name,
        expires_on: asset.warranty_expires_on,
        state: wEval.state,
        days_remaining: wEval.days_remaining,
      });
    }

    const aEval = evaluateExpiryRadar(asset.amc_expires_on, asOf, windowDays);
    if (
      (aEval.state === "expiring_within_30_days" || aEval.state === "expired") &&
      asset.amc_expires_on &&
      aEval.days_remaining !== null
    ) {
      amcAlerts.push({
        asset_id: asset.id,
        asset_tag: asset.asset_tag,
        name: asset.name,
        expires_on: asset.amc_expires_on,
        state: aEval.state,
        days_remaining: aEval.days_remaining,
      });
    }
  }

  const openMaintenance = params.maintenanceLogs.filter(
    (m) => m.status === "open" || m.status === "in_progress",
  );

  return {
    warranty_alerts: warrantyAlerts,
    amc_alerts: amcAlerts,
    pending_disposals: pendingDisposals,
    open_maintenance: openMaintenance,
  };
}

// ---------------------------------------------------------------------------
// 2-step disposal governance guard
// ---------------------------------------------------------------------------

export function canRequestDisposal(
  currentStatus: AssetStatus | string,
): { ok: true } | { ok: false; reason: string } {
  if (currentStatus === "disposed") {
    return { ok: false, reason: "Asset is already disposed" };
  }
  if (currentStatus === "disposal_pending") {
    return { ok: false, reason: "Asset already has a pending disposal request" };
  }
  return { ok: true };
}

export function validateDisposalApproval(params: {
  currentStatus: AssetStatus | string;
  actorRole: string;
  disposalReason: string | null | undefined;
}): { ok: true } | { ok: false; statusCode: 403 | 409 | 422; reason: string } {
  if (params.actorRole !== "principal" && params.actorRole !== "super_admin") {
    return {
      ok: false,
      statusCode: 403,
      reason: "Only principal or super_admin may approve fixed asset disposal",
    };
  }
  if (params.currentStatus !== "disposal_pending") {
    return {
      ok: false,
      statusCode: 409,
      reason: `Asset must be in 'disposal_pending' before approval (current status: '${params.currentStatus}')`,
    };
  }
  if (!params.disposalReason || params.disposalReason.trim().length < 5) {
    return {
      ok: false,
      statusCode: 422,
      reason: "A disposal_reason of at least 5 characters is mandatory",
    };
  }
  return { ok: true };
}
