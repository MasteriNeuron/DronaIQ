import { describe, it, expect, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn(() => { throw new Error("the disclosure page must never read cbse_disclosures directly"); }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc, from }) }));

const { supabaseSiteRepository } = await import("@/lib/site/repository");

describe("public disclosures cannot bypass approval", () => {
  it("reads only the approved projection (is_public alone publishes nothing)", async () => {
    rpc.mockResolvedValue({ data: [{ section: "general", item_key: "affiliation_no", label: "Affiliation", value: "2132", document_url: null, self_attested: true, issued_on: null, expiry_date: null, display_order: 1 }], error: null });
    const rows = await supabaseSiteRepository.getPublicDisclosures("t1");
    expect(rpc).toHaveBeenCalledWith("site_public_disclosures", { p_tenant: "t1" });
    expect(from).not.toHaveBeenCalled();
    expect(rows).toEqual([expect.objectContaining({ id: "affiliation_no", itemKey: "affiliation_no", selfAttested: true })]);
  });
  it("uses the item key, not an internal record id, as the public identifier", async () => {
    rpc.mockResolvedValue({ data: [{ section: "general", item_key: "k", label: "L", value: null, document_url: null, self_attested: false, issued_on: null, expiry_date: null, display_order: 0 }], error: null });
    expect(JSON.stringify(await supabaseSiteRepository.getPublicDisclosures("t1"))).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
  it("shows nothing if the projection fails, instead of falling back to the old flag", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await supabaseSiteRepository.getPublicDisclosures("t1")).toEqual([]);
    rpc.mockRejectedValue(new Error("network"));
    await expect(supabaseSiteRepository.getPublicDisclosures("t1")).rejects.toThrow();   // a thrown error is caught by the page's error boundary, never by the old query
    expect(from).not.toHaveBeenCalled();
  });
});
