"use client";
import { ActionForm } from "./ActionForm";
import { Field, inputCls, btnGhost } from "./ui";
import { magicLinkAction, signInAction } from "@/app/admin/login/actions";

export function LoginForms({ next }: { next: string }) {
  return (
    <div className="space-y-6">
      <ActionForm action={signInAction} submitLabel="Sign in" resetOnSuccess={false} buttonClassName="inline-flex w-full items-center justify-center rounded-lg bg-adm-navy px-4 py-2.5 text-sm font-medium text-white hover:bg-adm-navy-2 disabled:opacity-60">
        <input type="hidden" name="next" value={next} />
        <Field label="Email"><input name="email" type="email" required autoComplete="username" className={inputCls} /></Field>
        <Field label="Password"><input name="password" type="password" required autoComplete="current-password" className={inputCls} /></Field>
      </ActionForm>
      <div className="border-t border-adm-line pt-4">
        <p className="mb-2 text-xs text-adm-mute">Prefer no password? We will email you a one-time link.</p>
        <ActionForm action={magicLinkAction} submitLabel="Email me a link" buttonClassName={btnGhost}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email"><input name="email" type="email" required autoComplete="email" className={inputCls} /></Field>
        </ActionForm>
      </div>
    </div>
  );
}
