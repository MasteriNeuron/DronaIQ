import { AlertTriangle, MessageCircle, Smartphone } from "lucide-react";
import { estimateSmsSegments, renderTemplateBody } from "./format";
import type { CommsTemplateItem } from "./types";

export interface CommsMessagePreviewProps {
  template: CommsTemplateItem;
  variableValues: Record<string, string>;
}

export function CommsMessagePreview({
  template,
  variableValues,
}: CommsMessagePreviewProps) {
  const { rendered, missingKeys } = renderTemplateBody(template, variableValues);
  const smsEstimate = estimateSmsSegments(rendered, template.channel);

  return (
    <div className="space-y-3 rounded-2xl border border-[#E1EAE6] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E1EAE6] pb-2.5 text-xs">
        <span className="flex items-center gap-1.5 font-bold text-[#202B45]">
          {template.channel === "sms" ? (
            <Smartphone className="h-3.5 w-3.5 text-[#0F746C]" aria-hidden="true" />
          ) : (
            <MessageCircle className="h-3.5 w-3.5 text-[#00A99D]" aria-hidden="true" />
          )}
          <span>
            {template.channel === "sms"
              ? "TRAI DLT SMS Render Preview"
              : "WhatsApp Business Message Preview"}
          </span>
        </span>
        <span className="font-mono text-[11px] text-[#64748B]">
          {template.channel === "sms"
            ? template.dltSenderId || "Sender ID"
            : template.whatsappTemplateName || template.name}
        </span>
      </div>

      {missingKeys.length > 0 ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[#B45309]/35 bg-[#FFF2DA] px-3 py-2 text-[11px] font-semibold text-[#B45309]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {missingKeys.length} unmapped placeholder
            {missingKeys.length === 1 ? "" : "s"} remaining. All required variables must be
            provided before dispatch.
          </span>
        </div>
      ) : null}

      {template.channel === "whatsapp" ? (
        <div className="rounded-2xl border border-[#E1EAE6] bg-[#E2F8EF]/55 p-4 text-xs">
          {template.headerText?.trim() ? (
            <p className="mb-1.5 font-bold text-[#183A37]">
              {template.headerText.trim()}
            </p>
          ) : null}

          <p className="whitespace-pre-line leading-relaxed text-[#202B45]">
            {rendered}
          </p>

          {template.footerText?.trim() ? (
            <p className="mt-2 text-[11px] text-[#64748B]">
              {template.footerText.trim()}
            </p>
          ) : null}

          {template.buttons && template.buttons.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#E1EAE6] pt-2.5">
              {template.buttons.map((btn, idx) => (
                <span
                  key={`${btn.label}-${idx}`}
                  className="inline-flex items-center rounded-xl border border-[#E1EAE6] bg-white px-3 py-1 text-[11px] font-semibold text-[#0F746C]"
                >
                  {btn.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-4 whitespace-pre-line text-xs leading-relaxed text-[#202B45]">
            {rendered}
          </div>

          {smsEstimate.applicable ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
              <span className="tabular-nums">
                Est. {smsEstimate.chars} chars · {smsEstimate.encoding} ·{" "}
                <strong className="text-[#202B45]">
                  ~{smsEstimate.estimatedSegments} segment
                  {smsEstimate.estimatedSegments === 1 ? "" : "s"}
                </strong>
              </span>
              <span>Estimated only — aggregator verifies final count.</span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
