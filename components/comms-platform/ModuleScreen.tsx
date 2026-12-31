"use client";

import { Suspense, type ReactNode } from "react";
import { ModuleFrame } from "./ModuleFrame";
import type { Caps } from "./types";
import { OverviewScreen } from "./screens/Overview";
import { HistoryScreen } from "./screens/History";
import { CampaignsScreen } from "./screens/Campaigns";
import { TemplatesScreen } from "./screens/Templates";
import { EmergencyScreen } from "./screens/Emergency";
import { SettingsScreen } from "./screens/Settings";

function pick(slug: string, caps: Caps): ReactNode {
  switch (slug) {
    case "": return <OverviewScreen />;
    case "history": return <HistoryScreen caps={caps} />;
    case "campaigns": return <CampaignsScreen caps={caps} />;
    case "templates": return <TemplatesScreen caps={caps} />;
    case "emergency": return <EmergencyScreen caps={caps} />;
    case "settings": return <SettingsScreen caps={caps} />;
  }
  return null;
}

/** One client entry point: the section tabs plus the screen for the current section. */
export function ModuleScreen({ slug, caps }: { slug: string; caps: Caps }) {
  return (
    <ModuleFrame current={slug}>
      <Suspense fallback={<p className="text-sm text-[#64748B]" role="status">Loading…</p>}>{pick(slug, caps)}</Suspense>
    </ModuleFrame>
  );
}
