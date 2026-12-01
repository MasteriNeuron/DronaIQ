import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { DockFixture } from "./DockFixture";

export const metadata: Metadata = { title: "Dock fixture", robots: { index: false, follow: false } };

const VIEWS = ["principal", "parent", "console"] as const;

/**
 * A visual fixture of the phone dock with sample data, for the CI screenshot audit (the real portals need a signed-in user).
 * It exists only when DQ_UI_FIXTURES=1 is set on the server; everywhere else, production included, it is a 404.
 */
export default async function Page({ params }: { params: Promise<{ view: string }> }) {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  const { view } = await params;
  const v = view.replace(/-more$/, "");
  if (!(VIEWS as readonly string[]).includes(v)) notFound();
  return <DockFixture view={v as (typeof VIEWS)[number]} />;
}
