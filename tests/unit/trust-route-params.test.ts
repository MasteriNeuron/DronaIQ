import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ data: [], error: null }) }) }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => ({ id: "11111111-1111-1111-1111-111111111111" }) }));

describe("trustRoute without URL parameters", () => {
  it("answers when Next passes no params object (the /api/v1/trust list route)", async () => {
    const { trustRoute } = await import("@/lib/api/trust");
    const GET = trustRoute(async ({ params }) => new Response(JSON.stringify({ params }), { status: 200 }));
    for (const next of [undefined, {} as never]) {
      const res = await GET(new Request("http://localhost/api/v1/trust"), next);
      expect(res.status).toBe(200);
    }
  });
});
