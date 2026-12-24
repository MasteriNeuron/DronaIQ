"use client";

import { useState, useTransition, type ReactNode } from "react";
import type { McActionResult } from "../actions";

export function McActionForm({
  action,
  submitLabel,
  buttonClassName = "mc-btn mc-btn-primary",
  resetOnSuccess = true,
  className = "mc-stack",
  children,
}: {
  action: (formData: FormData) => Promise<McActionResult>;
  submitLabel: string;
  buttonClassName?: string;
  resetOnSuccess?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<McActionResult | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      const res = await action(fd);
      setResult(res);
      if (res.ok && resetOnSuccess) {
        form.reset();
      }
    });
  }

  return (
    <form className={className} onSubmit={onSubmit}>
      {children}
      <div>
        <button type="submit" className={buttonClassName} disabled={pending}>
          {pending ? "Working…" : submitLabel}
        </button>
      </div>
      {result ? (
        <div
          className={`mc-banner ${result.ok ? "mc-banner-success" : "mc-banner-danger"}`}
          role={result.ok ? "status" : "alert"}
        >
          <span>{result.message}</span>
        </div>
      ) : null}
    </form>
  );
}
