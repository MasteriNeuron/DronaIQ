import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CardsDesk } from "@/components/cards/desk/CardsDesk";

export const metadata: Metadata = { title: "Cards desk fixture", robots: { index: false, follow: false } };
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** The cards desk without a sign-in, for browser tests. A 404 unless DQ_UI_FIXTURES=1. The APIs are faked by the test. */
export default async function Page() {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  return <CardsDesk classes={[{ id: A, name: "Class 8", sections: [{ id: B, name: "A" }] }]} terms={[{ id: A, name: "Half-yearly 2026" }]} />;
}
