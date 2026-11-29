import { MessageCircle, Smartphone } from "lucide-react";
import type { CommsChannel, CommsComplianceSummary } from "./types";

export interface CommsChannelSelectorProps {
  selectedChannel: CommsChannel;
  onSelectChannel: (channel: CommsChannel) => void;
  compliance: CommsComplianceSummary | null;
  smsApprovedCount: number;
  whatsappApprovedCount: number;
}

export function CommsChannelSelector({
  selectedChannel,
  onSelectChannel,
  compliance,
  smsApprovedCount,
  whatsappApprovedCount,
}: CommsChannelSelectorProps) {
  const smsSelected = selectedChannel === "sms";
  const waSelected = selectedChannel === "whatsapp";

  return (
    <section
      aria-label="Select dispatch channel"
      className="grid gap-4 md:grid-cols-2"
    >
      {/* Card 1: TRAI DLT SMS */}
      <button
        type="button"
        onClick={() => onSelectChannel("sms")}
        aria-pressed={smsSelected}
        className={`rounded-3xl border p-5 text-left transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A99D] ${
          smsSelected
            ? "border-[#00A99D] bg-white ring-2 ring-[#00A99D]/25 shadow-sm"
            : "border-[#E1EAE6] bg-white/85 hover:border-[#36BB75]"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl ${
                smsSelected
                  ? "bg-[#0F746C] text-white"
                  : "bg-[#E2F8EF] text-[#0F746C]"
              }`}
            >
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#202B45]">TRAI DLT SMS</h2>
              <p className="text-xs text-[#64748B]">
                Header &amp; DLT template regulated dispatch
              </p>
            </div>
          </div>

          <span className="rounded-full bg-[#E2F8EF] px-3 py-1 text-xs font-semibold text-[#087F63] tabular-nums">
            {smsApprovedCount} approved
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E1EAE6] pt-3 text-xs">
          <div>
            <dt className="text-[#64748B]">Sender Header</dt>
            <dd className="mt-0.5 font-mono font-bold text-[#202B45]">
              {compliance?.senderHeaderRegistration.configuredHeader || "Not set"}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">DLT Entity</dt>
            <dd className="mt-0.5 font-semibold text-[#202B45]">
              {compliance?.dltEntityRegistration.entityIdMasked ||
                compliance?.dltEntityRegistration.state.replace(/_/g, " ") ||
                "Unverified"}
            </dd>
          </div>
        </dl>
      </button>

      {/* Card 2: WhatsApp Business */}
      <button
        type="button"
        onClick={() => onSelectChannel("whatsapp")}
        aria-pressed={waSelected}
        className={`rounded-3xl border p-5 text-left transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25B9FF] ${
          waSelected
            ? "border-[#25B9FF] bg-white ring-2 ring-[#25B9FF]/25 shadow-sm"
            : "border-[#E1EAE6] bg-white/85 hover:border-[#00A99D]"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl ${
                waSelected
                  ? "bg-[#00A99D] text-white"
                  : "bg-[#E5F7F7] text-[#0F746C]"
              }`}
            >
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#202B45]">
                WhatsApp Business
              </h2>
              <p className="text-xs text-[#64748B]">
                Meta-approved templates &amp; WABA account
              </p>
            </div>
          </div>

          <span className="rounded-full bg-[#E5F7F7] px-3 py-1 text-xs font-semibold text-[#0F746C] tabular-nums">
            {whatsappApprovedCount} approved
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E1EAE6] pt-3 text-xs">
          <div>
            <dt className="text-[#64748B]">WABA Account</dt>
            <dd className="mt-0.5 font-semibold text-[#202B45]">
              {compliance?.whatsappAccountConnection.wabaDisplayName ||
                compliance?.whatsappAccountConnection.state.replace(/_/g, " ") ||
                "Not connected"}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Template Governance</dt>
            <dd className="mt-0.5 font-semibold text-[#202B45]">
              Meta utility / marketing
            </dd>
          </div>
        </dl>
      </button>
    </section>
  );
}
