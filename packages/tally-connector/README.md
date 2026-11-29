# DronaIQ TallyPrime connector

A small Windows agent that turns every fee receipt recorded in DronaIQ into a **Receipt voucher in TallyPrime**.

* **Outbound only.** It polls DronaIQ over HTTPS. The school opens no port and needs no static IP.
* **Tally must be open.** Vouchers are posted to TallyPrime's local XML server (`http://localhost:9000`) only while Tally is running with the company loaded. If Tally is closed the agent waits; nothing is lost and no retry is burned.
* **No duplicates.** DronaIQ gives every ledger and voucher a permanent GUID. Tally matches on it, so renaming a ledger in Tally never creates a second ledger, and re-sending a voucher never posts it twice.
* **Auditable.** `lib.mjs` (XML builders) and `agent.mjs` (loop) are the whole program: no dependencies, no shell, no file access beyond its config. It talks to two hosts only: DronaIQ and `localhost`. Run `node agent.mjs --once --dry-run` to print the exact XML without posting anything.

## Setup (10 minutes)
1. Install Node.js 20+ on the accounts PC.
2. In TallyPrime: **F1 > Settings > Connectivity > Client/Server configuration** - set *TallyPrime acts as* **Server**, port **9000**.
3. In DronaIQ, create a Tally connector for your school and copy its token (shown once).
4. Copy `config.example.json` to `config.json` and set `company` to your company name exactly as in Tally. Set the token: `setx DRONAIQ_CONNECTOR_TOKEN "dq1...."` (open a new terminal afterwards).
5. Double-click `run-connector.bat`.

Chart-of-accounts mapping: student ledgers are created under **Sundry Debtors** and receipt accounts (Cash, UPI, ...) under **Bank Accounts**. Change a group name in Tally and the agent follows by GUID.
