/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS startup file for Passenger */
/* Startup file for cPanel "Setup Node.js App" (CloudLinux / Phusion Passenger) and any plain `node server.cjs` host.
 * Serves the production build in .next; run `npm run build` first. Passenger supplies PORT. */
process.env.NODE_ENV = "production";
const { createServer } = require("node:http");
const next = require("next");

const port = Number.parseInt(process.env.PORT || "3000", 10);
const app = next({ dev: false, hostname: "0.0.0.0", port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  createServer((req, res) => { handle(req, res).catch(() => { res.statusCode = 500; res.end("Internal Server Error"); }); })
    .listen(port, () => console.log(`DronaIQ ready on port ${port}`));
}).catch((e) => { console.error(e); process.exit(1); });
