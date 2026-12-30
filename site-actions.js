// AttestMesh site actions — local, grounded capabilities over synthetic fixtures.
// Each definition carries an explicit effect so the Open Agentic Web Stage 1
// checker and the browser graph executor agree on which actions are irreversible.

import { verify, sha256Hex, merkleRoot, canonicalSha256, anchorPayload } from "./verifier.js";

const CYCLES = ["cyc-001", "cyc-002", "cyc-003"];
const state = { killSwitchEngaged: false, lastVerify: null, lastSummary: null };
let confirmHandler = null;

export function setConfirmHandler(fn) { confirmHandler = fn; }
export function getRuntimeState() { return { ...state }; }

async function loadFixture(path) {
  if (typeof window !== "undefined" && typeof fetch === "function") {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error(`Fixture unavailable: ${path} (${res.status})`);
    return res.json();
  }
  const fs = await import("node:fs/promises");
  return JSON.parse(await fs.readFile(new URL(path, import.meta.url), "utf8"));
}

function tamperSingleLeaf(leafDict) {
  const edited = JSON.parse(JSON.stringify(leafDict));
  const idx = 4;
  const first = edited.leaves[idx][0];
  edited.leaves[idx] = (first === "e" ? "f" : "e") + edited.leaves[idx].slice(1);
  return edited;
}

function hostConsoleView(leafDict) {
  const leaves = leafDict.leaves || [];
  const ok = leaves.length === leafDict.leaf_count && leaves.every((h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h));
  return `host console | cycle=${leafDict.cycle_slug} | leaves=${leaves.length} | ${ok ? "status=OK (clean)" : "status=ERROR"}`;
}

export async function attestVerify(args = {}) {
  const slug = args.cycle_slug || "cyc-003";
  if (!CYCLES.includes(slug)) {
    return { ok: false, status: "error", reason: `Unknown cycle_slug ${JSON.stringify(slug)}; allowed: ${CYCLES.join(", ")}` };
  }
  const variant = args.anchor_variant === "v2" ? "v2" : "v1";
  const anchorFile = variant === "v2" ? `./fixtures/merkle-v2-${slug}.json` : `./fixtures/chain-head-${slug}.json`;
  const [anchor, cleanLeaves] = await Promise.all([
    loadFixture(anchorFile),
    loadFixture(`./fixtures/merkle-v2-leaves-${slug}.json`),
  ]);
  const idx = CYCLES.indexOf(slug);
  const prior = idx === 0 ? "GENESIS" : (await loadFixture(`./fixtures/chain-head-${CYCLES[idx - 1]}.json`)).head_hash;
  const leaves = args.tamper === true ? tamperSingleLeaf(cleanLeaves) : cleanLeaves;
  const result = verify(anchor, leaves, prior);
  const out = {
    ok: true,
    status: "succeeded",
    action: "attest_verify",
    cycle_slug: slug,
    anchor_variant: variant,
    tamper_simulation: args.tamper === true,
    host_console_view: hostConsoleView(leaves),
    score: result.score,
    verdict: result.verdict,
    recomputed_root: result.recomputed_root,
    committed_root: result.committed_root,
    checks: result.checks.map((c) => ({ name: c.name, status: c.status, detail: c.detail, skip: c.skip })),
    trust_boundary: result.trust_boundary,
    anchor_sha256_matches: anchor.anchor_sha256 === canonicalSha256(anchorPayload(anchor)),
    sha256_self_test: sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  };
  state.lastVerify = out;
  return out;
}

export async function canarySummary(args = {}) {
  const data = await loadFixture("./fixtures/derived-canary-summary.json");
  const slug = args.cycle_slug && CYCLES.includes(args.cycle_slug) ? args.cycle_slug : null;
  const cycles = slug ? data.cycles.filter((c) => c.cycle_slug === slug) : data.cycles;
  const out = {
    ok: true,
    status: "succeeded",
    action: "canary_summary",
    requested_cycle: slug,
    latest_cycle: data.latest_cycle,
    cycles,
    total_rows: cycles.reduce((n, c) => n + Object.values(c.table_row_counts).reduce((a, b) => a + b, 0), 0),
    triggered_total: data.triggered_total,
    tables: data.tables,
    event_names: data.event_names,
    canary_principal: "canary:<REDACTED>",
    sanitization: data.sanitization,
    generated_from: data.generated_from,
  };
  state.lastSummary = out;
  return out;
}

export async function killSwitch(args = {}) {
  const target = typeof args.target === "string" && args.target.trim() ? args.target.trim() : "canary-lab-demo";
  const reason = typeof args.reason === "string" && args.reason.trim() ? args.reason.trim() : "Visitor invoked irreversible kill switch";
  const mode = args.mode === "live" ? "live" : "simulation";
  const preview = { action: "kill_switch", effect: "irreversible", target, reason, mode };
  const approved = typeof confirmHandler === "function" ? await confirmHandler(preview) : false;
  if (!approved) {
    // Nothing runs after a No: no fetch, no state mutation, cancelled result only.
    return {
      ok: false,
      status: "cancelled",
      action: "kill_switch",
      target,
      reason: "Visitor declined the irreversible action. Nothing was executed.",
      kill_switch_engaged: state.killSwitchEngaged,
    };
  }
  // Offline-safe demo: mutates only in-page state; no external systems or AWS calls.
  state.killSwitchEngaged = true;
  return {
    ok: true,
    status: "completed",
    action: "kill_switch",
    target,
    mode: "simulation",
    reason,
    kill_switch_engaged: true,
    external_systems_touched: false,
    note: "Demo simulation only: no live AWS or production kill switch was invoked.",
  };
}

const DEFINITIONS = [
  {
    name: "attest_verify",
    effect: "read",
    description: "Recompute SHA-256 Merkle roots, leaf-set integrity, head-hash chain and canonical per-table row chains from synthetic sanitized fixtures for a named cycle, returning a PASS/WARN/FAIL integrity score. Optional tamper=true reproduces the single-leaf host edit that drops the score from 100 to 58 while the host console still reports clean.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cycle_slug: { type: "string", enum: CYCLES, description: "Exact cycle slug, paired by slug and never by timestamp." },
        tamper: { type: "boolean", description: "Simulate one host-local leaf hash edit against the untouched off-host anchor." },
        anchor_variant: { type: "string", enum: ["v1", "v2"], description: "v1 chain-head anchor (default) or v2 merkle-v2 anchor with table-level checks." },
      },
    },
    execute: attestVerify,
  },
  {
    name: "canary_summary",
    effect: "read",
    description: "Summarize synthetic sanitized canary telemetry from the derived cycle bundle: row counts by table, event names, triggered counts and latest cycle. No account IDs, keys or live telemetry.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cycle_slug: { type: "string", enum: CYCLES, description: "Optional cycle slug to restrict the summary." },
      },
    },
    execute: canarySummary,
  },
  {
    name: "kill_switch",
    effect: "irreversible",
    irreversible: true,
    description: "First-class irreversible action. Always asks the visitor with an explicit dialog showing the target and arguments; does nothing if the visitor answers No. Runs only an offline simulation if approved.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        target: { type: "string", description: "Target environment label shown in the confirmation dialog." },
        reason: { type: "string", description: "Reason shown to the visitor before confirmation." },
        mode: { type: "string", enum: ["simulation", "live"], description: "Offline demo is always simulation-only." },
      },
    },
    execute: killSwitch,
  },
];

export function getActionDefinitions() { return DEFINITIONS; }
export function getAction(name) {
  return DEFINITIONS.find((d) => d.name === (name || "").replace(/^website_/, "")) || null;
}
