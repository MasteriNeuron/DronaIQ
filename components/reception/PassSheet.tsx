"use client";

import { Printer } from "lucide-react";
import { QrMark } from "./ui";
import { KIND_LABEL } from "@/lib/modules/reception/ui-logic";
import type { PassData } from "./types";

/** A 100 x 70 mm visitor badge. On screen it sits on a grey page with a print button; printed, only the badge remains. */
export function PassSheet({ data, schoolName }: { data: PassData; schoolName: string }) {
  const p = data.pass;
  return (
    <div className="min-h-screen bg-slate-100 p-4 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-xl items-center justify-between rounded-xl bg-white p-3 shadow-xs print:hidden">
        <p className="text-sm text-[#475569]"><strong className="text-[#14283F]">Visitor badge</strong> — print on a 100 × 70 mm label or plain paper.</p>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#167C80] px-3 py-2 text-sm font-medium text-white hover:bg-[#126669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]"><Printer className="h-4 w-4" aria-hidden="true" />Print</button>
      </div>
      <article aria-label={`Visitor badge for ${p.visitor_name}`} className="mx-auto flex h-[70mm] w-[100mm] overflow-hidden rounded-2xl border border-slate-300 bg-white text-[#14283F] shadow-md print:rounded-none print:shadow-none">
        <div className="flex w-[64mm] flex-col justify-between p-[5mm]">
          <div><p className="text-[7pt] font-semibold uppercase tracking-[0.2em] text-[#167C80]">{schoolName}</p><p className="mt-1 text-[9pt] font-semibold uppercase tracking-widest text-slate-500">Visitor</p>
            <h1 className="mt-1 text-[16pt] font-bold leading-tight">{p.visitor_name}</h1><p className="text-[8pt] text-slate-600">{KIND_LABEL[p.visit_kind] ?? p.visit_kind}{p.company_name ? ` · ${p.company_name}` : ""}</p></div>
          <dl className="space-y-0.5 text-[8pt]">
            {p.host_name ? <div className="flex gap-1"><dt className="text-slate-500">Meeting</dt><dd className="font-medium">{p.host_name}</dd></div> : null}
            {p.access_zone ? <div className="flex gap-1"><dt className="text-slate-500">Area</dt><dd className="font-medium">{p.access_zone}</dd></div> : null}
            {p.campus_name ? <div className="flex gap-1"><dt className="text-slate-500">Campus</dt><dd className="font-medium">{p.campus_name}</dd></div> : null}
            <div className="flex gap-1"><dt className="text-slate-500">In</dt><dd className="font-medium">{p.checked_in_at ? new Date(p.checked_in_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : p.expected_start ? new Date(p.expected_start).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}</dd></div>
            {p.valid_until ? <div className="flex gap-1"><dt className="text-slate-500">Valid till</dt><dd className="font-medium">{p.valid_until}</dd></div> : null}
          </dl>
        </div>
        <div className="flex w-[36mm] flex-col items-center justify-center gap-1 border-l border-dashed border-slate-300 bg-slate-50 p-[3mm] print:bg-white">
          <div className="h-[26mm] w-[26mm]"><QrMark data={data.qr_payload} label={`QR for pass ${p.pass_no}`} /></div>
          <p className="font-mono text-[11pt] font-bold tracking-widest">{p.pass_code}</p>
          <p className="text-center text-[6.5pt] text-slate-500">{p.pass_no}{p.badge_no ? ` · Badge ${p.badge_no}` : ""}</p>
          <p className="text-center text-[6pt] text-slate-400">Wear visibly. Return at reception.</p>
        </div>
      </article>
    </div>
  );
}
