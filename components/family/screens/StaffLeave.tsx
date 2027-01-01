"use client";

import "../family.css";
import { useState } from "react";
import { api } from "../api";
import type { ReviewLeave } from "../types";
import { leaveDays } from "@/lib/modules/family/ui-logic";
import { Banner, Btn, EmptyNote, Modal, ScreenHeader, Status, TextAreaField, day, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { classText } from "@/lib/text/classLabel";

const TABS = [["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Declined"]] as const;

/** Office and class teachers: leave that guardians sent for students they are responsible for. The server decides who is in scope. */
export function StaffLeaveScreen() {
  const [status, setStatus] = useState<string>("pending");
  const r = useResource((s) => api.reviewLeave(status, { signal: s }), [status]);
  const [target, setTarget] = useState<{ l: ReviewLeave; decision: "approved" | "rejected" } | null>(null);
  const note = useNotice();
  return (
    <div className="fam-shell fam-shell-parent space-y-5">
      <ScreenHeader
        title="Student leave"
        description="Leave requested by parents. Approving it marks the days as excused leave for the family; attendance is still marked by the teacher."
      />
      {note.node}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status">
        {TABS.map(([v, l]) => (
          <Btn key={v} variant={status === v ? "primary" : "secondary"} small onClick={() => setStatus(v)} role="tab" aria-selected={status === v}>
            {l}
          </Btn>
        ))}
      </div>
      {r.error && !r.data ? (
        <PortalErrorState compact message={r.error} onRetry={r.reload} />
      ) : !r.data ? (
        <div className="fam-skeleton h-36" aria-busy="true" aria-label="Loading" />
      ) : r.data.items.length === 0 ? (
        <EmptyNote>No {status === "pending" ? "requests are waiting" : "requests here"}.</EmptyNote>
      ) : (
        <section className="fam-card">
          <ul className="divide-y divide-[#E2E8F0]">
            {r.data.items.map((l) => (
              <li key={l.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5 text-sm">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-[#0A2142]">
                    {l.student_name}{" "}
                    <span className="font-normal text-[#64748B]">
                      · {classText(l.class_label)}
                      {l.section ? ` ${l.section}` : ""} · {l.admission_no}
                    </span>
                  </p>
                  <p className="font-medium text-[#10243D]">
                    {day(l.from_date)}
                    {l.to_date !== l.from_date ? ` to ${day(l.to_date)}` : ""} · {leaveDays(l)} day{leaveDays(l) > 1 ? "s" : ""}
                  </p>
                  <p className="text-[#475569]">{l.reason}</p>
                  {l.decision_note ? <p className="text-xs text-[#64748B]">Note: {l.decision_note}</p> : null}
                  <p className="text-xs text-[#94A3B8]">Sent {when(l.created_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {l.status === "pending" ? (
                    <>
                      <Btn small onClick={() => setTarget({ l, decision: "approved" })}>Approve</Btn>
                      <Btn small variant="secondary" onClick={() => setTarget({ l, decision: "rejected" })}>Decline</Btn>
                    </>
                  ) : (
                    <Status value={l.status} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {target ? (
        <Decide
          t={target}
          onClose={() => setTarget(null)}
          onDone={(m) => {
            setTarget(null);
            note.say(m);
            r.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function Decide({ t, onClose, onDone }: { t: { l: ReviewLeave; decision: "approved" | "rejected" }; onClose: () => void; onDone: (m: string) => void }) {
  const [text, setText] = useState("");
  const act = useAction();
  const ok = t.decision === "approved";
  return (
    <Modal
      title={`${ok ? "Approve" : "Decline"} leave for ${t.l.student_name}`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Close</Btn>
          <Btn
            variant={ok ? "primary" : "danger"}
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                await api.decideLeave(t.l.id, t.decision, text.trim());
                onDone(ok ? "Leave approved. The parent has been told." : "Leave declined. The parent has been told.");
              })
            }
          >
            {ok ? "Approve" : "Decline"}
          </Btn>
        </>
      }
    >
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <TextAreaField label="Note to the parent (optional)" value={text} onChange={setText} maxLength={500} />
    </Modal>
  );
}
