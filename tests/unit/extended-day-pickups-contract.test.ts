import { describe, expect, it } from "vitest";
import { normalizePickups } from "../../app/admin/(console)/extended-day/_lib/api";

describe("extended-day pickup list contract", () => {
  it("unwraps the server object and maps person_phone", () => {
    const rows = normalizePickups({
      authorisations: [{ id: "a1", person_name: "Asha", person_phone: "9000000000", status: "active", restricted: false }],
      m4_guardians: [],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.phone).toBe("9000000000");
    expect(rows[0]?.id_document_ref).toBeNull();
  });
  it("accepts a bare array and survives nonsense", () => {
    expect(normalizePickups([{ id: "a", phone: "1" }])[0]?.phone).toBe("1");
    expect(normalizePickups(null)).toEqual([]);
    expect(normalizePickups({})).toEqual([]);
  });
});
