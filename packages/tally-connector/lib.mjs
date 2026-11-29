// DronaIQ TallyPrime connector: pure helpers (no I/O). Zero dependencies on purpose, so the whole agent can be read in a few minutes.
// Everything this agent can ever send to Tally is built by the functions below.

export const AGENT_VERSION = "1.0.0";

/** Escape text for XML element content / attribute values. */
export function xmlEscape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
}

/** Integer paise -> "1234.50". Integer maths only: no float rounding on money. */
export function paiseToAmount(paise) {
  if (!Number.isSafeInteger(paise) || paise <= 0) throw new RangeError("amount must be a positive integer of paise");
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

/** "2026-11-28" -> "20261128" (Tally date format). */
export function tallyDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) throw new RangeError("date must be YYYY-MM-DD");
  return isoDate.replaceAll("-", "");
}

const envelope = (reportName, company, message) => `<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY><IMPORTDATA>
    <REQUESTDESC><REPORTNAME>${reportName}</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEscape(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ""}</REQUESTDESC>
    <REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">${message}</TALLYMESSAGE></REQUESTDATA>
  </IMPORTDATA></BODY>
</ENVELOPE>`;

/**
 * Ledger master. The GUID is DronaIQ's stable id for this ledger: Tally matches on GUID, so a ledger the school later renames
 * inside Tally is the SAME ledger, never a duplicate. `alter` renames via the name Tally currently shows for that GUID.
 */
export function buildLedgerXml(item, company, currentTallyName) {
  const p = item.payload;
  if (p.action === "alter" && currentTallyName) {
    return envelope("All Masters", company, `<LEDGER NAME="${xmlEscape(currentTallyName)}" ACTION="Alter"><NAME.LIST><NAME>${xmlEscape(p.name)}</NAME></NAME.LIST><GUID>${xmlEscape(p.guid)}</GUID></LEDGER>`);
  }
  return envelope("All Masters", company, `<LEDGER NAME="${xmlEscape(p.name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(p.name)}</NAME></NAME.LIST><GUID>${xmlEscape(p.guid)}</GUID><PARENT>${xmlEscape(p.parent)}</PARENT><ISBILLWISEON>No</ISBILLWISEON></LEDGER>`);
}

/**
 * Receipt voucher: credit the student's ledger, debit the receipt account. `names` maps ledger GUID -> the name Tally CURRENTLY shows
 * (fetched just before posting), falling back to the name DronaIQ sent.
 */
export function buildVoucherXml(item, company, names = {}) {
  const p = item.payload;
  const party = names[item.party?.guid] ?? item.party?.name;
  const account = names[item.account?.guid] ?? item.account?.name;
  if (!party || !account) throw new Error("voucher is missing its ledger names");
  const amount = paiseToAmount(p.amount_paise);
  const guid = xmlEscape(p.voucher_guid);
  return envelope("Vouchers", company, `<VOUCHER REMOTEID="${guid}" VCHTYPE="Receipt" ACTION="Create" OBJVIEW="Accounting Voucher View">
      <GUID>${guid}</GUID>
      <DATE>${tallyDate(p.date)}</DATE>
      <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
      <VOUCHERNUMBER>${xmlEscape(p.voucher_number)}</VOUCHERNUMBER>
      <PARTYLEDGERNAME>${xmlEscape(party)}</PARTYLEDGERNAME>
      <NARRATION>${xmlEscape(p.narration)}</NARRATION>
      <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>
      <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEscape(party)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amount}</AMOUNT></ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEscape(account)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${amount}</AMOUNT></ALLLEDGERENTRIES.LIST>
    </VOUCHER>`);
}

/** Read-only request: every ledger's Name and GUID, so renames made inside Tally are followed. */
export function buildLedgerLookupXml(company) {
  return `<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>DronaIQLedgers</ID></HEADER>
  <BODY><DESC>
    <STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>${company ? `<SVCURRENTCOMPANY>${xmlEscape(company)}</SVCURRENTCOMPANY>` : ""}</STATICVARIABLES>
    <TDL><TDLMESSAGE><COLLECTION NAME="DronaIQLedgers"><TYPE>Ledger</TYPE><FETCH>Name, GUID</FETCH></COLLECTION></TDLMESSAGE></TDL>
  </DESC></BODY>
</ENVELOPE>`;
}

const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** guid (lower-case) -> current ledger name, from the collection export. */
export function parseLedgerCollection(xml) {
  const out = {};
  for (const m of xml.matchAll(/<LEDGER\b[^>]*?\bNAME="([^"]*)"[^>]*>([\s\S]*?)<\/LEDGER>/g)) {
    const g = /<GUID>\s*([^<\s]+)\s*<\/GUID>/.exec(m[2]);
    if (g) out[g[1].toLowerCase()] = unescapeXml(m[1]);
  }
  return out;
}

/**
 * Tally's import answer. "Already exists" counts as success: the item was delivered earlier (the agent crashed before reporting),
 * and the GUID guarantees Tally holds exactly one copy.
 */
export function parseImportResponse(xml) {
  const num = (tag) => { const m = new RegExp(`<${tag}>\\s*(\\d+)\\s*</${tag}>`).exec(xml); return m ? Number(m[1]) : 0; };
  const created = num("CREATED"), altered = num("ALTERED"), errors = num("ERRORS"), ignored = num("IGNORED");
  const lineErrors = [...xml.matchAll(/<LINEERROR>([\s\S]*?)<\/LINEERROR>/g)].map((m) => unescapeXml(m[1]).trim());
  const duplicate = lineErrors.some((e) => /already exists|duplicate/i.test(e));
  if (created + altered > 0 && errors === 0) return { ok: true, detail: `created=${created} altered=${altered}` };
  if (duplicate) return { ok: true, detail: "already present in Tally (GUID match)" };
  if (errors === 0 && ignored === 0 && lineErrors.length === 0 && /<RESPONSE>/.test(xml)) return { ok: true, detail: "accepted" };
  return { ok: false, detail: lineErrors.join("; ") || (ignored ? "ignored by Tally" : `tally returned ${errors} error(s)`) };
}

/** Plain-language hint when Tally is not reachable. */
export const TALLY_DOWN_HINT = "TallyPrime is not reachable. Open TallyPrime, load the company, and enable F1 > Settings > Connectivity > 'TallyPrime acts as: Server' on port 9000.";
