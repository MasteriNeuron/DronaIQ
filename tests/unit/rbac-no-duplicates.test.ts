import { describe, expect, it } from "vitest";
import { PERMISSIONS, RBAC_MATRIX, ROLES } from "@/lib/auth/rbac";

const duplicates = (list: readonly string[]) => [...new Set(list.filter((item, i) => list.indexOf(item) !== i))];

describe("RBAC lists have no repeated entries", () => {
  // The IAM roles page keys each row by permission name; a repeat there makes React warn and can drop or double a row.
  it("the permission catalogue lists every permission once", () => {
    expect(duplicates(PERMISSIONS)).toEqual([]);
  });

  it.each(ROLES)("the %s role grants every permission once", (role) => {
    expect(duplicates(RBAC_MATRIX[role])).toEqual([]);
  });
});
