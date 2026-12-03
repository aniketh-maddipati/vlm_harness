// Runs suites from Tools/solari/suites.sh in Solari sandboxes. Started by run.sh, which builds the archive,
// checks it and puts the key in SOLARI_API_KEY (from Keychain; never printed, written or logged here).
//   node runner.mjs --archive F --logs DIR --table F --n N --jobs J --suites a,b,… [--setup-only] [--rebuild]
// Every sandbox it makes carries metadata tool=lumina-solari and is killed on exit, error, Ctrl-C, SIGTERM
// and when ~/LuminaEvidence/.tests-off appears; the next run kills any a killed -9 runner left behind.
import { SandboxClient } from "@solarisdk/sandbox";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const EVID = path.join(os.homedir(), "LuminaEvidence");
const OFF = path.join(EVID, ".tests-off");
const LEDGER = path.join(EVID, "solari", "spend.json");
const DURS = path.join(EVID, "solari", "durations.json");
const TAG = { tool: "lumina-solari" };
// Free plan rates (docs.getsolari.com/pricing, 2026-12-03): per vCPU-hour, per GB-hour. SOLARI_RATE_CPU / _GB override.
const RATE_CPU = +(process.env.SOLARI_RATE_CPU || 0.0525), RATE_GB = +(process.env.SOLARI_RATE_GB || 0.0165);
const BUDGET = +(process.env.SOLARI_BUDGET || 10);
const CPU = +(process.env.SOLARI_CPU || 2), MEM = +(process.env.SOLARI_MEM_MB || 4096), DISK = +(process.env.SOLARI_DISK_GB || 16);

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes(k);
const ARCHIVE = arg("--archive"), LOGS = arg("--logs"), N = +arg("--n", 1), JOBS = +arg("--jobs", 1);
const WANT = (arg("--suites", "") || "").split(",").filter(Boolean);
if (!process.env.SOLARI_API_KEY) { console.error("solari: no SOLARI_API_KEY (run.sh reads it from Keychain)"); process.exit(2); }
const key = process.env.SOLARI_API_KEY; delete process.env.SOLARI_API_KEY;   // not inherited by anything this starts
const client = new SandboxClient({ apiKey: key });

// ---- suites: NAME|LIMIT|NEEDS|COMMAND lines (run.sh: web_suites.sh's suites + suites.sh's extras)
const table = fs.readFileSync(arg("--table") || die("--table FILE (run.sh writes it)"), "utf8");
const SUITES = table.split("\n").filter((l) => l.trim()).map((l) => {
  const [name, limit, needs, ...cmd] = l.split("|");
  return { name, limit: +limit, needs, cmd: cmd.join("|") };
});
const picked = WANT.length ? WANT.map((n) => SUITES.find((s) => s.name === n) || die(`unknown suite ${n}`)) : SUITES;

// ---- state, teardown
const live = new Map();   // id -> { sbx, born }
let spent = 0, stopping = false;
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, "utf8")) : { total: 0, runs: [] };
const cost = (secs) => (secs / 3600) * (CPU * RATE_CPU + (MEM / 1024) * RATE_GB);
function die(m) { console.error("solari: " + m); process.exit(2); }
const t0 = Date.now(), secs = (t) => ((Date.now() - t) / 1000).toFixed(0);

async function kill(id) {
  const s = live.get(id); if (!s) return;
  live.delete(id);
  spent += cost((Date.now() - s.born) / 1000);
  try { await client.kill(id); } catch (e) { console.error(`solari: kill ${id.slice(0, 8)}… failed: ${e.message} (the next run kills it)`); }
}
async function teardown() { await Promise.all([...live.keys()].map(kill)); }
function saveLedger(extra) {
  if (fs.existsSync(LEDGER)) Object.assign(ledger, JSON.parse(fs.readFileSync(LEDGER, "utf8")));   // another run may have saved since
  ledger.total = +(ledger.total + spent).toFixed(4);
  ledger.runs.push({ at: new Date().toISOString(), usd: +spent.toFixed(4), ...extra });
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, async () => {
  if (stopping) return; stopping = true;
  console.log(`\nsolari: ${sig}, killing ${live.size} sandbox(es)`);
  await teardown(); saveLedger({ aborted: sig }); process.exit(130);
});
const offTimer = setInterval(async () => {
  if (!stopping && fs.existsSync(OFF)) { stopping = true; console.log("solari: tests switched off (.tests-off), killing sandboxes"); await teardown(); saveLedger({ aborted: "tests-off" }); process.exit(75); }
}, 2000);

async function create(extra) {
  const sbx = await client.create({ template: "base", cpu: CPU, memMb: MEM, diskGb: DISK, idleTimeoutMs: 20 * 60 * 1000,
    lifecycle: { onTimeout: "kill" }, metadata: { ...TAG, pid: String(process.pid) }, ...extra });
  live.set(sbx.id, { sbx, born: Date.now() });
  return sbx;
}
// A dropped control channel (websocket 1006) is Solari's, not the suite's: reconnect and try again, twice.
async function retry(sbx, what, fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= 2 || stopping || !/channel|socket|1006|ECONNRESET|closed/i.test(e?.message || "")) throw e;
      console.log(`solari: ${what}: ${e.message}, reconnecting (${i + 1}/2)`);
      await new Promise((r) => setTimeout(r, 3000));
      try { await sbx.reconnect(); } catch {}
    }
  }
}
async function sh(sbx, script, opts) { return retry(sbx, "command", () => sh1(sbx, script, opts)); }
async function sh1(sbx, script, { limit = 600, env = {}, log } = {}) {
  const out = log ? fs.createWriteStream(log) : null;
  const h = await sbx.commands.start("bash", { args: ["-c", script], env, timeoutMs: (limit + 60) * 1000,
    onStdout: (d) => out?.write(d), onStderr: (d) => out?.write(d) });
  const rc = await h.wait();
  if (out) await new Promise((r) => out.end(r));
  return rc;
}

// ---- main
let code = 1;
try {
  if (fs.existsSync(OFF)) { console.log("solari: tests are switched off (~/LuminaEvidence/.tests-off)"); process.exit(75); }
  if (ledger.total >= BUDGET) die(`spent $${ledger.total} of the $${BUDGET} budget (SOLARI_BUDGET); ask the owner`);
  fs.mkdirSync(LOGS, { recursive: true });

  // leftovers of a runner killed -9: only those whose runner on this Mac is gone (another worker's stay)
  const alive = (pid) => { try { process.kill(+pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
  for await (const s of client.listAll({ metadata: TAG })) {
    if (["running", "paused", "starting"].includes(s.state) && !alive(s.metadata?.pid)) { console.log(`solari: killing a leftover sandbox (${s.state})`); await client.kill(s.sandboxId); }
  }

  // the setup snapshot
  const setup = fs.readFileSync(path.join(HERE, "setup.sh")), req = fs.readFileSync(path.join(ROOT, "Tools/parity/requirements.txt"));
  const snapName = "lumina-tests-" + createHash("sha256").update(setup).update(req).digest("hex").slice(0, 12);
  let snap = null;
  for await (const s of client.listAllSnapshots({ kind: "sandbox" })) if (s.name === snapName) { snap = s.id; break; }
  if (!snap || flag("--rebuild")) {
    const t = Date.now();
    console.log(`solari: building ${snapName} (setup.sh: apt, Node, Playwright Chromium, Python deps)…`);
    const sbx = await create({ workload: "build" });
    await sbx.files.upload("/tmp/setup.sh", setup); await sbx.files.upload("/tmp/lumina-requirements.txt", req);
    const rc = await sh(sbx, "bash /tmp/setup.sh", { limit: 900, log: path.join(LOGS, "setup.log") });
    if (rc !== 0) throw new Error(`setup.sh exit ${rc} (${path.join(LOGS, "setup.log")})`);
    snap = await sbx.snapshot(snapName);
    await kill(sbx.id);
    console.log(`solari: ${snapName} built in ${secs(t)} s`);
    // older setups: 8 GB each, and storage past 10 GB is billed
    const old = []; for await (const o of client.listAllSnapshots({ kind: "sandbox" })) if (o.name?.startsWith("lumina-tests-") && o.name !== snapName) old.push(o);
    for (const o of old) { try { await client.deleteSnapshot(o.id); console.log(`solari: deleted old snapshot ${o.name}`); } catch (e) { console.log(`solari: old snapshot ${o.name} not deleted: ${e.message}`); } }
  }
  if (flag("--setup-only")) { code = 0; throw "done"; }

  // N sandboxes from the snapshot, as many as the plan allows
  const tBoot = Date.now(), sbxs = [];
  let capNote = "";
  // at the plan's cap: go on with what we have, or (none yet: another worker holds them) wait SOLARI_WAIT s
  const capped = (e) => e.code === "ConcurrencyLimitExceeded" || e.constructor?.name === "ConcurrencyLimitError";
  const waitUntil = Date.now() + 1000 * +(process.env.SOLARI_WAIT || 900);
  for (let i = 0; i < N && !stopping; i++) {
    try { sbxs.push(await create({ fromSnapshot: snap })); }
    catch (e) {
      if (!capped(e)) throw e;
      if (sbxs.length) { capNote += ` (asked ${N}; plan allows ${sbxs.length})`; break; }
      if (Date.now() > waitUntil) throw new Error("no sandbox free within SOLARI_WAIT (the plan's cap is in use)");
      if (!capNote) { capNote = " (waited for a free sandbox)"; console.log("solari: the plan's sandboxes are all in use, waiting…"); }
      await new Promise((r) => setTimeout(r, 15000)); i--;
    }
  }
  if (!sbxs.length) throw new Error("no sandbox");
  const archive = fs.readFileSync(ARCHIVE);
  await Promise.all(sbxs.map(async (s) => {
    await retry(s, "upload", () => s.files.upload("/tmp/lumina.tar.gz", archive));
    // webkit-server.mjs spawns /usr/bin/python3.12 (Ubuntu 24.04's, as CI); Debian 12's is 3.11 with the same gi
    const rc = await sh(s, "rm -rf /work && mkdir -p /work && tar -xzf /tmp/lumina.tar.gz -C /work && rm /tmp/lumina.tar.gz" +
      " && { [ -e /usr/bin/python3.12 ] || ln -s /usr/bin/python3 /usr/bin/python3.12; }");
    if (rc !== 0) throw new Error("unpack failed");
  }));
  const boot = secs(tBoot);
  console.log(`solari: ${sbxs.length} sandbox(es)${capNote} × ${JOBS} job(s), ${CPU} vCPU / ${MEM / 1024} GB, up in ${boot} s · ${picked.length} suites`);

  // longest first, from the last durations seen (else the limit), shared queue
  const durs = fs.existsSync(DURS) ? JSON.parse(fs.readFileSync(DURS, "utf8")) : {};
  const queue = picked.filter((s) => s.needs !== "alone").sort((a, b) => (durs[b.name] ?? b.limit) - (durs[a.name] ?? a.limit));
  const alone = picked.filter((s) => s.needs === "alone");   // timing-sensitive: one at a time, after the rest
  const results = [];
  const env = { PATH: "/opt/py/bin:/usr/local/bin:/usr/bin:/bin", NODE_PATH: "/usr/local/lib/node_modules", LANG: "C.UTF-8",
    LUMINA_BUILD: process.env.LUMINA_BUILD || "solari" };   // LUMINA_BUILD: no .git in the archive; HOME stays the sandbox's (/home/root, Playwright's browsers)
  async function worker(sbx, k) {
    for (let s; (s = queue.shift()) && !stopping;) {
      const t = Date.now(), log = path.join(LOGS, `${s.name}.log`);
      const file = `/tmp/suite-${s.name}.sh`, b64 = Buffer.from(s.cmd + "\n").toString("base64");
      const rc = await sh(sbx, `echo ${b64} | base64 -d > ${file} && cd /work && timeout -k 10 ${s.limit} bash ${file}`, { limit: s.limit, env, log });
      const took = +secs(t), status = rc === 0 ? "PASS" : rc === 124 || rc === -1 ? "TIME" : "FAIL";
      durs[s.name] = took;
      results.push({ name: s.name, status, rc, secs: took, sandbox: k });
      console.log(`${status.padEnd(5)} ${s.name.padEnd(20)} ${String(took).padStart(4)} s  [s${k}]`);
      if (status !== "PASS") for (const l of fs.readFileSync(log, "utf8").trimEnd().split("\n").slice(-8)) console.log("      " + l);
    }
  }
  await Promise.all(sbxs.flatMap((s, k) => Array.from({ length: JOBS }, () => worker(s, k + 1))));
  queue.push(...alone); await worker(sbxs[0], 1);
  await teardown();
  fs.writeFileSync(DURS, JSON.stringify(durs, null, 1));
  const pass = results.filter((r) => r.status === "PASS").length;
  fs.writeFileSync(path.join(LOGS, "results.json"), JSON.stringify({ n: sbxs.length, jobs: JOBS, cpu: CPU, memMb: MEM, wall: +secs(t0), boot: +boot, usd: +spent.toFixed(4), results }, null, 1));
  saveLedger({ n: sbxs.length, jobs: JOBS, suites: picked.length, pass, wall: +secs(t0) });
  console.log(`solari: ${pass === picked.length ? "PASS" : "FAIL"} ${pass}/${picked.length} · N=${sbxs.length}${capNote} j=${JOBS} · wall ${secs(t0)} s (boot ${boot} s) · ≈$${spent.toFixed(3)} (all runs $${ledger.total.toFixed(2)} of $${BUDGET}) · logs ${LOGS}`);
  code = pass === picked.length ? 0 : 1;
} catch (e) {
  if (e !== "done") console.error("solari: error: " + (e?.message || e));
  await teardown();
  if (e === "done") saveLedger({ setup: true }); else saveLedger({ error: String(e?.message || e) });
  if (e === "done") console.log(`solari: setup only · ≈$${spent.toFixed(3)} (all runs $${ledger.total.toFixed(2)} of $${BUDGET})`);
} finally {
  clearInterval(offTimer);
  process.exit(code);
}
