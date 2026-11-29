import { AlertTriangle, Archive, CheckCircle2, Clock, Globe, Lock, Users } from "lucide-react";
import { formatIstDate } from "@/lib/portal/format";
import {
  AUDIENCE_META,
  getDocumentExpiryState,
  type KnowledgeAudience,
  type KnowledgeStatus,
} from "./types";

export function KnowledgeAudienceBadge({ audience }: { audience: KnowledgeAudience }) {
  const label = AUDIENCE_META[audience].label;

  if (audience === "public") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#42BDE8]/50 bg-[#E7F6FC] px-2.5 py-0.5 text-xs font-semibold text-[#0369A1]">
        <Globe className="h-3.5 w-3.5 text-[#0369A1]" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (audience === "students_parents") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4958C8]/25 bg-[#EDEBFF] px-2.5 py-0.5 text-xs font-semibold text-[#4958C8]">
        <Users className="h-3.5 w-3.5 text-[#4958C8]" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#202B45]/20 bg-[#202B45]/10 px-2.5 py-0.5 text-xs font-semibold text-[#202B45]">
      <Lock className="h-3.5 w-3.5 text-[#202B45]" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function KnowledgeStatusBadge({
  status,
  expiresOn,
  todayYmd,
}: {
  status: KnowledgeStatus;
  expiresOn: string | null;
  todayYmd: string;
}) {
  if (status === "archived") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E8F2] bg-[#F5F6FC] px-2.5 py-0.5 text-xs font-medium text-[#68738A]">
        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Archived</span>
      </span>
    );
  }

  const expiryState = getDocumentExpiryState(expiresOn, todayYmd);

  if (expiryState === "expired") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F18B78]/45 bg-[#FCE9E5] px-2.5 py-0.5 text-xs font-semibold text-[#9A3412]">
        <AlertTriangle className="h-3.5 w-3.5 text-[#F18B78]" aria-hidden="true" />
        <span>Expired ({formatIstDate(expiresOn)})</span>
      </span>
    );
  }

  if (expiryState === "expiring_soon") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E58A35]/40 bg-[#FFF2DA] px-2.5 py-0.5 text-xs font-semibold text-[#92400E]">
        <Clock className="h-3.5 w-3.5 text-[#E58A35]" aria-hidden="true" />
        <span>Expiring {formatIstDate(expiresOn)}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#087F63]/25 bg-[#DDF3E9] px-2.5 py-0.5 text-xs font-semibold text-[#087F63]">
      <CheckCircle2 className="h-3.5 w-3.5 text-[#087F63]" aria-hidden="true" />
      <span>Active</span>
    </span>
  );
}
