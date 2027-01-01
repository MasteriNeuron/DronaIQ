"use client";
import { useRouter, usePathname } from "next/navigation";
import { useTransition } from "react";

/** Server-rendered results, URL-driven filter; startTransition keeps the current table on screen while the next one loads. */
export function FilterTabs({ param, current, options }: { param: string; current: string; options: { value: string; label: string }[] }) {
  const router = useRouter(); const path = usePathname(); const [pending, start] = useTransition();
  return (
    <div role="tablist" aria-label="Filter" className={`inline-flex max-w-full overflow-x-auto rounded-lg border border-adm-line bg-white p-0.5 ${pending ? "opacity-70" : ""}`}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={current === o.value} type="button"
          onClick={() => start(() => router.replace(o.value === options[0]!.value ? path : `${path}?${param}=${o.value}`, { scroll: false }))}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${current === o.value ? "bg-adm-navy text-white" : "text-adm-mute hover:text-adm-ink"}`}>{o.label}</button>
      ))}
    </div>
  );
}
