/* Startup file for a host that asks for one ("Startup file" in the Node.js app settings). It runs scripts/start-server.mjs, which starts
 * `next start` pinned to two cores with capped threads and memory, so DronaIQ fits beside GateIQ on the shared plan. Build first (the
 * build runs on GitHub, never on the server). PORT comes from the host. */
"use strict";
import("./scripts/start-server.mjs").catch((e) => { console.error(e); process.exit(1); });
