"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { btnPrimary } from "./ui";

export interface FormState { ok?: boolean; message?: string }
export type FormAction = (prev: FormState, data: FormData) => Promise<FormState>;

function Submit({ label, className }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={className ?? btnPrimary}>{pending ? "Working…" : label}</button>;
}

/**
 * Generic wrapper for a server action. Only a short status message ever comes back: field values (passwords, tokens, keys)
 * are never returned, so nothing sensitive can be echoed into the page.
 */
export function ActionForm({ action, submitLabel, children, className, buttonClassName, resetOnSuccess = true }: {
  action: FormAction; submitLabel: string; children: ReactNode; className?: string; buttonClassName?: string; resetOnSuccess?: boolean;
}) {
  const [state, run] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={run} className={className ?? "space-y-3"} autoComplete="off">
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Submit label={submitLabel} className={buttonClassName} />
        {state.message ? <p role="status" className={`text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.message}</p> : null}
      </div>
    </form>
  );
}
