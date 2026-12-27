import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptArchive, encryptArchive } from "@/lib/offboarding/archive";
import { exportSchool, type ExportFiles } from "@/lib/offboarding/export";

const PASS = "correct horse battery staple";
const TENANT = "0ff00000-0000-4000-8000-0000000000aa";
async function* from(lines: string[]) { yield* lines; }
const collect = async (g: AsyncIterable<Buffer>) => { const out: Buffer[] = []; for await (const b of g) out.push(b); return out; };
const rpc = async (fn: string) => (fn === "hq_school_export_tables" ? [] : null);
const files = (content: Buffer, size = content.length, key = `tenants/${TENANT}/private/a.pdf`): ExportFiles => ({
  list: async () => [{ key, size }],
  read: async function* () { yield content.subarray(0, 100_000); yield content.subarray(100_000); },
});
const run = async (f: ExportFiles) => { const out: string[] = []; for await (const l of exportSchool(rpc, "actor", TENANT, f)) out.push(l); return out; };

describe("school offboarding archive", () => {
  it("opens again with the passphrase and only with it", async () => {
    const lines = ["a\n", "x".repeat(200_000) + "\n", "z\n"];
    const parts = await collect(encryptArchive(from(lines), PASS));
    const archive = Buffer.concat(parts);
    expect(archive.includes(Buffer.from("xxxxxxxx"))).toBe(false);
    expect(decryptArchive(archive, PASS).toString()).toBe(lines.join(""));
    expect(() => decryptArchive(archive, `${PASS}!`)).toThrow();
    const changed = Buffer.from(archive);
    changed[changed.length - 1]! ^= 1;
    expect(() => decryptArchive(changed, PASS)).toThrow();
    // Dropping the last record, or cutting inside one, is detected.
    expect(() => decryptArchive(archive.subarray(0, archive.length - parts.at(-1)!.length), PASS)).toThrow();
    expect(() => decryptArchive(archive.subarray(0, archive.length - 5), PASS)).toThrow();
    await expect(collect(encryptArchive(from(lines), "short"))).rejects.toThrow();
  });

  it("includes each stored file with a matching size and hash", async () => {
    const content = Buffer.alloc(700_000, 7);
    const out = await run(files(content));
    const { manifest } = JSON.parse(out.pop()!);
    expect(manifest.storageFilesIncluded).toBe(true);
    const data = Buffer.concat(out.map((l) => JSON.parse(l)).filter((l) => l.file).map((l) => Buffer.from(l.data, "base64")));
    expect(data.equals(content)).toBe(true);
    expect(manifest.files).toEqual([{ key: `tenants/${TENANT}/private/a.pdf`, bytes: 700_000, sha256: createHash("sha256").update(content).digest("hex") }]);
  });

  it("fails instead of writing a short file or another school's file", async () => {
    await expect(run(files(Buffer.alloc(10), 11))).rejects.toThrow(/changed or was cut off/);
    await expect(run(files(Buffer.alloc(10), 10, "tenants/other/private/a.pdf"))).rejects.toThrow(/outside/);
  });
});
