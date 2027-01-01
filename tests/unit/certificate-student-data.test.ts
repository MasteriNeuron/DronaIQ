import { describe, expect, it } from "vitest";
import { loadCanonicalStudentData } from "../../lib/modules/certificates/sis-data-adapter";

// A stand-in for the database that, like the real students table, has `dob` and no `date_of_birth`.
function fakeDb(studentError = false) {
  const chain = (table: string, cols = "") => {
    const c: Record<string, unknown> = {};
    for (const k of ["eq", "in"]) c[k] = () => c;
    c.select = (s: string) => { cols = s; return c; };
    c.maybeSingle = async () => {
      if (table !== "students") return { data: null, error: null };
      if (studentError || cols.includes("date_of_birth")) return { data: null, error: { message: "column students.date_of_birth does not exist" } };
      return { data: { id: "s1", full_name: "Aarav Sharma", admission_no: "NPA/2200", class_label: "8", dob: "2013-04-09" }, error: null };
    };
    c.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
    return c;
  };
  return { from: (t: string) => chain(t) } as never;
}

describe("certificate student data", () => {
  it("reads the student and their date of birth from the real column", async () => {
    const r = await loadCanonicalStudentData(fakeDb(), "t1", "s1");
    expect(r).toMatchObject({ fullName: "Aarav Sharma", admissionNo: "NPA/2200", classLabel: "8", dateOfBirth: "2013-04-09" });
  });
  it("a database failure is an error, not 'student not found'", async () => {
    await expect(loadCanonicalStudentData(fakeDb(true), "t1", "s1")).rejects.toMatchObject({ status: 500 });
  });
});
