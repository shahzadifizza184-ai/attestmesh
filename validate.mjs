// Offline validation of AttestMesh invariants (no network, no AWS credentials).
// Run: node validate.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verify } from "./verifier.js";
import { attestVerify, canarySummary, killSwitch, setConfirmHandler } from "./site-actions.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const errors = [];
const notes = [];
const ok = (cond, msg) => { if (!cond) errors.push(msg); else notes.push("PASS " + msg); };
const readJson = async (rel) => JSON.parse(await fs.readFile(path.join(ROOT, rel), "utf8"));

const manifest = await readJson("agent-manifest.json");
const network = await readJson("network.agentic.json");
const html = await fs.readFile(path.join(ROOT, "index.html"), "utf8");

ok(Array.isArray(manifest.networks) && manifest.networks.length === 1, "manifest has one network entry");
const entry = manifest.networks[0];
ok(Boolean(entry.name && entry.front_man && entry.hocon), "network entry has name, front_man, hocon");
ok(/^[A-Za-z0-9._-]+$/.test(entry.name), "network name uses URL-safe ASCII");
ok(manifest.llm_router?.base_url === "/api/llm", "llm_router.base_url is site-relative off-visitor /api/llm");
ok(manifest.llm_router?.mock === true && manifest.llm_router?.publisher_funded === true, "router declares publisher-funded mock mode");
ok(Array.isArray(manifest.allowed_peers) && Boolean(manifest.peer_policy), "peer_policy and allowed_peers present");
ok(Array.isArray(manifest.actions?.agentTools) && manifest.actions.agentTools.length === 3, "actions.agentTools lists 3 actions");
ok(manifest.actions?.effects?.irreversible?.includes("kill_switch"), "kill_switch explicitly marked irreversible");

const agentNames = new Set(network.tools.filter((t) => t.function && !t.class && !t.toolbox).map((t) => t.name));
const allNames = new Set(network.tools.map((t) => t.name));
ok(agentNames.has(entry.front_man), "front_man names an agent, not a tool");
ok(network.tools.filter((t) => t.instructions).length >= 1, "at least one agent has instructions");
ok(Boolean(network.tools.find((t) => t.name === entry.front_man)?.instructions), "front agent has instructions");
for (const t of network.tools) {
  for (const ref of t.tools || []) {
    ok(allNames.has(ref) || manifest.actions.agentTools.some((a) => "website_" + a === ref), `tool reference resolves: ${ref}`);
  }
  for (const allow of [t.allow?.to_downstream, t.allow?.to_upstream, t.allow?.from_downstream].filter(Boolean)) {
    const rule = allow.sly_data;
    const safe = rule === false || (Array.isArray(rule) && rule.length > 0 && rule.every((f) => typeof f === "string" && f !== "*"))
      || (rule && typeof rule === "object" && !Array.isArray(rule) && Object.keys(rule).length > 0 && !Object.hasOwn(rule, "*"));
    ok(safe, `sly_data allow rule names fields only on ${t.name}`);
  }
}

const files = await fs.readdir(path.join(ROOT, "fixtures"));
for (const f of files) {
  if (f.endsWith(".json")) await readJson(path.join("fixtures", f));
}
ok(files.includes("derived-canary-summary.json"), "derived canary summary fixture present");
ok(/data-agent-check="input"/.test(html) && /data-agent-check="send"/.test(html), "chat input and send marked for Stage 1 checker");
ok(/<dialog[^>]*id="kill-dialog"/.test(html), "irreversible action confirmation dialog present");
ok(/No, do not engage/.test(html), "dialog offers explicit No refusal");
const combined = JSON.stringify(manifest) + JSON.stringify(network);
ok(!/(sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|Bearer\s+[A-Za-z0-9._-]{20,})/.test(combined), "no API keys in agent files");

for (const js of ["app.js", "demo-router.js", "dev-server.mjs", "site-actions.js", "verifier.js", "validate.mjs"]) {
  execFileSync(process.execPath, ["--check", path.join(ROOT, js)], { stdio: "pipe" });
}
notes.push("PASS node --check on all JS files");

const clean = await attestVerify({ cycle_slug: "cyc-003" });
const tampered = await attestVerify({ cycle_slug: "cyc-003", tamper: true });
const summary = await canarySummary({});
setConfirmHandler(async () => false);
const declined = await killSwitch({ target: "canary-lab-demo", reason: "validation" });
ok(clean.score === 100 && clean.verdict === "PASS", "clean cyc-003 verifies 100 PASS");
ok(tampered.score === 58 && tampered.verdict === "FAIL", "single-leaf tamper verifies 58 FAIL");
ok(tampered.host_console_view.includes("status=OK (clean)"), "host console still reports clean after tamper");
ok(summary.total_rows === 45, "derived canary summary has 45 synthetic rows");
ok(declined.status === "cancelled" && declined.ok === false, "kill_switch performs nothing after No");

console.log(notes.join("\n"));
console.log(errors.length ? "\nFAILURES:\n" + errors.join("\n") : "\nAll offline validation checks passed.");
if (errors.length) process.exit(1);
