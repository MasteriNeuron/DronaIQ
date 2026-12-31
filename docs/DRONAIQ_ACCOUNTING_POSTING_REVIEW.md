# DronaIQ: accounting posting rules for accountant review

Candidate 1.2. **Status: not approved. Office posting is off.** This is an engineering description of what the code does,
not accounting advice. It asks the school's accountant to approve, change or reject each rule and the cutover.

## 1. What is switched on

| Posting | State in this candidate |
|---|---|
| Online gateway capture (`payment.captured`) | On, unchanged from `main` |
| Gateway settlement, when a bank line is matched | On, unchanged from `main` |
| Vouchers (maker-checker) and manual journals | On, unchanged from `main` |
| Office receipts, receipt reversals, gateway refunds | **Off.** Added in 1.1; posts only for a school listed in `FEE_OFFICE_POSTING=<tenant-id>:YYYY-MM-DD`, and nothing dated before that day |

Candidate 1.1 posted office receipts, reversals and refunds for every school that had a chart of accounts, with no switch.
1.2 closes that. No history is backfilled and no balance is invented.

## 2. Accounts in the default chart

1110 Bank, 1120 Gateway/UPI clearing, 1130 Cash in hand, 1300 Fees receivable, 2100 Advance fee, 2150 Caution deposits,
4100 to 4300 Fee income, 5500/5510 Gateway charges and GST, 5900 Fee refunds. Every account is editable per school.

## 3. Rules by transaction

Dates are the Indian calendar day. "Once" means a unique `(school, idempotency key)` in the journal.

| Transaction | Debit | Credit | When | Duplicate prevention | Question for the accountant |
|---|---|---|---|---|---|
| Office cash receipt | 1130 | 1300 | Receipt recorded | `fee.payment_captured:<payment id>` | Is a cash book or day-end deposit entry also required? None exists |
| Cheque receipt | 1110 | 1300 | Receipt recorded, **before clearance** | same | Should cheques sit in "cheques in hand" until cleared? There is no clearance state |
| Cheque bounce / receipt reversal | mirror of the receipt | mirror | Reversal date | `fee.payment_reversed:<payment id>` | Bank charges on a bounce are not posted |
| Bank transfer receipt | 1110 | 1300 | Receipt recorded | `fee.payment_captured:<payment id>` | Should it wait for the bank statement line? |
| UPI QR / UPI autopay / "other" recorded at the office | 1120 (rule account) | 1300 | Receipt recorded | same | A QR that pays straight into the school's bank never clears from 1120. Which account? "Other" needs a rule |
| Online gateway payment | 1120 | 1300 | Capture | same key as the receipt, so one entry | Confirm |
| Gateway settlement | 1110, 5500, 5510 | 1120 | Bank line matched | per bank line | GST input credit treatment on 5510 |
| Gateway refund | 5900 | 1120 | Refund processed | per refund id | Expense, or reduce income / reopen receivable? **The student's fee record is not changed by a refund**: the invoice still shows paid |
| Fee demand | (rule 1300 / 4100 exists) | | **Never posted** | | Without it, receipts drive 1300 negative. Accrual or cash basis? This also affects `main`'s online captures |
| Advance fee | (rule 1120 / 2100 exists) | | **Never posted** | | Unallocated money is credited to 1300 |
| Waiver, concession, adjustment | none | none | Not posted | | Which accounts, and only if demands are posted |
| Caution deposit, fine, transport fee | as any receipt (1300) | | | | Should heads map to 2150 / 4200 / 4300? Posting does not look at fee heads |
| Opening balances | manual entry, `source_type = opening_balance` | | Entered by principal or accountant | only if a key is supplied | Who prepares and signs off? No second approver |
| Manual journal | chosen | chosen | Entered | a random key when none is supplied, so **a double submit posts twice** | Require maker-checker (vouchers have it) or a client key? |
| Journal reversal | mirror | mirror | Principal only | an entry can be reversed once | Confirm |

Controls that already hold: entries must balance, the period must be open, accounts must be active and belong to the
school, posted entries are immutable, and each posting is audited.

## 4. Reconciliation and duplicates

- Bank statement import and matching cover gateway settlements. Office receipts are **not** matched to bank lines.
- M11 fee reconciliation and M12 bank reconciliation are separate records; nothing checks M11 receipts against M12 journals.
- A manual journal for a receipt that is also posted automatically **will double count**. Nothing detects it. Do not enable
  office posting while staff still journal receipts by hand, unless that practice stops on the cutover date.
- A failed posting (no open period, missing account) is retried and then dead-lettered. Someone must watch that queue.
- A receipt dated after the cutover that is processed while the setting is blank is skipped for good, not queued.
  Set the value before the cutover day, and restart the app.

## 5. Cutover procedure (proposed, needs approval)

1. Accountant approves section 3, including the accrual or cash question.
2. Pick the cutover date at a period start. Stop manual journalling of fee receipts from that day.
3. Close and agree the old books to the day before. Enter opening balances as reviewed manual entries.
4. Create the financial year and periods, check every account and rule.
5. Set `FEE_OFFICE_POSTING` for that one school before the cutover day.
6. Daily for the first month: receipts register total against journal total by method; dead-letter queue empty.
7. To stop: blank the setting. Posted entries stay; correct them by reversal.

Not tested: real gateway or bank files, a real school's chart, volume.

## Sign-off

| Accountant | Date | Approved rules | Changes required | Cutover date |
|---|---|---|---|---|
| | | | | |
