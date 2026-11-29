import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export interface SectionCardProps {
  id?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  actionLink?: {
    label: string;
    href: string;
  };
  empty?: {
    isEmpty: boolean;
    content: ReactNode;
  };
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SectionCard({
  id,
  title,
  description,
  action,
  actionLink,
  empty,
  footer,
  children,
  className = "",
}: SectionCardProps) {
  return (
    <section
      id={id}
      className={`flex flex-col rounded-xl border border-[#E2E8F0] bg-white shadow-xs ${className}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-sans text-base font-semibold text-[#14283F]">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">{description}</p>
          ) : null}
        </div>
        {action || actionLink ? (
          <div className="flex shrink-0 items-center gap-2">
            {action}
            {actionLink ? (
              <Link
                href={actionLink.href}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14283F] transition hover:border-[#167C80] hover:text-[#167C80]"
              >
                <span>{actionLink.label}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="flex-1 p-5">
        {empty?.isEmpty ? empty.content : children}
      </div>

      {footer ? (
        <footer className="border-t border-[#E2E8F0] bg-slate-50/60 px-5 py-3 text-xs text-[#64748B]">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
