"use client";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { acceptInviteAction, type AcceptState } from "@/app/invite/actions";

function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="dq-neu-btn flex w-full items-center justify-center rounded-full px-6 py-4 text-lg font-bold text-white disabled:opacity-60">{pending ? "Joining…" : "Accept and continue"}</button>;
}

export function AcceptInviteForm({ token }: { token: string }) {
  const [s, run] = useActionState<AcceptState, FormData>(acceptInviteAction, {});
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      {s.message ? <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{s.message}</p> : null}
      <Submit />
    </form>
  );
}
