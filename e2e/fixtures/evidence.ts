import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { execSync } from "node:child_process";

export type QaModuleStatus =
  | "VERIFIED_FUNCTIONAL"
  | "FAILED"
  | "BLOCKED"
  | "PARTIALLY_VERIFIED"
  | "NOT_TESTED";

export interface QaEvidenceRecord {
  timestamp: string;
  commitSha: string;
  environment: string;
  moduleId: string;
  userRole: string;
  tenantCampusContext: string;
  viewport: string;
  testName: string;
  businessAssertion: string;
  authorizationAssertion: string;
  apiNetworkErrors: { url: string; status: number }[];
  consoleErrors: string[];
  screenshotPath: string | null;
  tracePath: string | null;
  status: QaModuleStatus;
  notes?: string;
}

let cachedSha: string | null = null;

export function currentCommitSha(): string {
  if (cachedSha) return cachedSha;
  try {
    cachedSha = execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    cachedSha = process.env.QA_COMMIT_SHA || "unknown";
  }
  return cachedSha;
}

export function recordQaEvidence(record: Omit<QaEvidenceRecord, "timestamp" | "commitSha" | "environment">): QaEvidenceRecord {
  const full: QaEvidenceRecord = {
    timestamp: new Date().toISOString(),
    commitSha: currentCommitSha(),
    environment: process.env.PLAYWRIGHT_BASE_URL || "local-unconfigured",
    ...record,
  };
  const outPath = join(process.cwd(), "qa-artifacts", "evidence", "qa-evidence.jsonl");
  mkdirSync(dirname(outPath), { recursive: true });
  appendFileSync(outPath, `${JSON.stringify(full)}\n`, "utf8");
  return full;
}
