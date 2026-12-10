"use client";

import { useState } from "react";
import { AiraAdminConsole } from "@/components/aira-admin/AiraAdminConsole";

/** Development-only: answers the console's API calls from sample data. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function MockAdmin({ data, tab }: { data: Record<string, any>; tab: string }) {
  useState(() => {
    if (typeof window === "undefined") return;
    const real = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const m = url.match(/\/api\/v1\/aira\/admin\/([a-z]+)/);
      if (!m) return real(input, init);
      const body = init?.method && init.method !== "GET" ? { ok: true } : (data[m[1]!] ?? { ok: true });
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  return <AiraAdminConsole schoolName="Drona Public School" initialTab={tab as never} />;
}
