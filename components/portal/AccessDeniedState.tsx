import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";

export interface AccessDeniedStateProps {
  mode: "unauthorized" | "forbidden";
  signInHref?: string;
  fallbackHref?: string;
  fallbackLabel?: string;
  forbiddenTitle?: string;
  forbiddenDescription?: string;
}

export function AccessDeniedState({
  mode,
  signInHref = "/login",
  fallbackHref = "/dashboard",
  fallbackLabel = "Return to workspace",
  forbiddenTitle = "Principal access required",
  forbiddenDescription = "Your current school account does not have permission to access this workspace.",
}: AccessDeniedStateProps) {
  const isUnauth = mode === "unauthorized";

  return (
    <div
      role="alert"
      className="mx-auto mt-12 max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center shadow-xs"
    >
      <div
        className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
          isUnauth ? "bg-amber-50 text-[#D89A36]" : "bg-red-50 text-[#DC2626]"
        }`}
      >
        {isUnauth ? (
          <Lock className="h-5 w-5" aria-hidden="true" />
        ) : (
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        )}
      </div>

      <h1 className="mt-4 font-sans text-lg font-semibold text-[#14283F]">
        {isUnauth ? "Session expired" : forbiddenTitle}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
        {isUnauth
          ? "Your session has expired. Please sign in to continue."
          : forbiddenDescription}
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {isUnauth ? (
          <Link
            href={signInHref}
            className="inline-flex items-center justify-center rounded-lg bg-[#167C80] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#126669]"
          >
            Sign in
          </Link>
        ) : (
          <Link
            href={fallbackHref}
            className="inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#14283F] transition hover:border-[#167C80] hover:text-[#167C80]"
          >
            {fallbackLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
