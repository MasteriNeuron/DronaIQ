import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Encrypted school archive: "DQX1", a 16-byte salt, then records of [4-byte length][12-byte IV][ciphertext][16-byte tag].
 * AES-256-GCM with a key derived from the passphrase. Each record is bound to its position and to whether it is the
 * last one, so a changed, reordered or cut-off archive does not open. The passphrase is never stored.
 */
const MAGIC = Buffer.from("DQX1");
export const MIN_PASSPHRASE = 16;
const RECORD = 64 * 1024;
const keyFor = (passphrase: string, salt: Buffer) => scryptSync(passphrase, salt, 32);
const aad = (index: number, last: boolean) => Buffer.from(`DQX1:${index}:${last ? 1 : 0}`);

export async function* encryptArchive(lines: AsyncIterable<string>, passphrase: string): AsyncGenerator<Buffer> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error("passphrase too short");
  const salt = randomBytes(16), key = keyFor(passphrase, salt);
  let index = 0, pending: Buffer = Buffer.alloc(0);
  const seal = (plain: Buffer, last: boolean) => {
    const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(aad(index++, last));
    const body = Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    return Buffer.concat([length, body]);
  };
  yield Buffer.concat([MAGIC, salt]);
  for await (const line of lines) {
    pending = Buffer.concat([pending, Buffer.from(line)]);
    while (pending.length > RECORD) { yield seal(pending.subarray(0, RECORD), false); pending = pending.subarray(RECORD); }
  }
  yield seal(pending, true);
}

export function decryptArchive(archive: Buffer, passphrase: string): Buffer {
  if (!archive.subarray(0, 4).equals(MAGIC)) throw new Error("not a school archive");
  const key = keyFor(passphrase, archive.subarray(4, 20));
  const out: Buffer[] = [];
  for (let at = 20, index = 0; ; index++) {
    if (at + 4 > archive.length) throw new Error("archive is cut off");
    const length = archive.readUInt32BE(at), body = archive.subarray(at + 4, at + 4 + length);
    if (length < 28 || body.length !== length) throw new Error("archive is cut off");
    at += 4 + length;
    const last = at === archive.length;
    const d = createDecipheriv("aes-256-gcm", key, body.subarray(0, 12));
    d.setAAD(aad(index, last));
    d.setAuthTag(body.subarray(length - 16));
    out.push(d.update(body.subarray(12, length - 16)), d.final());
    if (last) return Buffer.concat(out);
  }
}
