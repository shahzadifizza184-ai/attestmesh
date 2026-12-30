// AttestMesh offline verifier — port of attestkit/src/attestkit/core.py (MIT).
// Pure SHA-256, canonical JSON, per-table row chains and Merkle checks.
// Operates only on synthetic sanitized fixtures bundled with this site.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const utf8 = (s) => new TextEncoder().encode(String(s));

export function sha256Bytes(input) {
  const bytes = input instanceof Uint8Array ? input : utf8(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(paddedLen - 4, bitLen >>> 0);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const dv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => dv.setUint32(i * 4, v));
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
export const sha256Hex = (input) => bytesToHex(sha256Bytes(input));

export const TABLES = ["events", "credentials", "tokens", "alerts", "dns_queries"];
export const GENESIS_PREV_HASH = "GENESIS";
export const CHECK_WEIGHTS = {
  "anchors-present": 30, "v2-version": 10, "cycle-pairing": 20,
  "leaf-set-integrity": 16, "per-table-merkle-roots": 30, "leaf-set-fingerprints": 10,
  "aggregate-merkle-root": 20, "merkle-root": 26, "head-hash-chain": 16,
  "telemetry-chain": 22, "dual-signature": 20, "freshness": 10,
};
const EXCLUDE_COLUMNS = {
  events: ["chain_hash", "country", "city", "asn", "org", "is_scanner", "scanner_name", "enriched"],
  credentials: ["chain_hash"],
  tokens: ["chain_hash", "triggered_count", "last_trigger", "last_trigger_src"],
  alerts: ["chain_hash", "notified"],
  dns_queries: ["chain_hash"],
};

function sortedStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(sortedStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + sortedStringify(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
export const canonicalJSON = sortedStringify;
export const canonicalSha256 = (obj) => sha256Hex(canonicalJSON(obj));

export function merkleRoot(leaves) {
  if (!leaves.length) return sha256Hex("");
  let level = leaves.map((leaf) => utf8(leaf));
  while (level.length > 1) {
    if (level.length % 2 === 1) level.push(level[level.length - 1]);
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const pair = new Uint8Array(level[i].length + level[i + 1].length);
      pair.set(level[i]);
      pair.set(level[i + 1], level[i].length);
      next.push(sha256Bytes(pair));
    }
    level = next;
  }
  return bytesToHex(level[0]);
}

export const leafFingerprint = (leaves) => sha256Hex(leaves.join("|"));
export const aggregateMerkleRoot = (tableRoots) => merkleRoot(tableRoots);
export const deriveHeadHash = (prior, root) => sha256Hex(`attestkit:v2|${prior || GENESIS_PREV_HASH}|${root}`);

export function canonicalRowHash(prevHash, row, table) {
  const excludes = new Set(EXCLUDE_COLUMNS[table] || ["chain_hash"]);
  const items = Object.entries(row)
    .filter(([k]) => !excludes.has(k))
    .map(([k, v]) => [k, v === null ? "" : v])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256Hex(`${prevHash}|${JSON.stringify(items)}`);
}

export function recomputeTableChain(rows, table, genesis = GENESIS_PREV_HASH) {
  const mismatches = [];
  let prev = genesis;
  let lastChainHash = genesis;
  let expectedLastChainHash = genesis;
  for (let i = 0; i < rows.length; i++) {
    const expected = canonicalRowHash(prev, rows[i], table);
    expectedLastChainHash = expected;
    lastChainHash = rows[i].chain_hash || "";
    if (lastChainHash !== expected) mismatches.push(i);
    prev = lastChainHash;
  }
  return {
    mismatches,
    last_chain_hash: lastChainHash,
    expected_last_chain_hash: expectedLastChainHash,
    max_id: rows.length ? rows[rows.length - 1].id : null,
  };
}

export function anchorPayload(anchor) {
  const payload = {
    cycle_slug: anchor.cycle_slug,
    head_hash: anchor.head_hash,
    leaf_count: anchor.leaf_count,
    created_at: anchor.created_at,
    merkle_root: anchor.merkle_root,
    version: anchor.version,
  };
  if (anchor.version === 2) {
    payload.ts = anchor.ts || anchor.created_at;
    payload.table_order = anchor.table_order;
    payload.tables = anchor.tables;
    payload.merkle_root_all = anchor.merkle_root_all;
  }
  return payload;
}

function check(name, status, detail, skip = false) {
  return { name, status, passed: status === "PASS", detail, skip };
}

function scoreOf(checks) {
  const total = checks.reduce((n, c) => n + (CHECK_WEIGHTS[c.name] || 10), 0);
  if (total <= 0) return 0;
  const deduction = checks.reduce((acc, c) => {
    if (c.status === "PASS") return acc;
    const normalized = (CHECK_WEIGHTS[c.name] || 10) * 100.0 / total;
    return acc + (c.status === "FAIL" ? normalized : Math.max(1.0, normalized * 0.6));
  }, 0);
  let score = Math.max(0, 100 - Math.round(deduction));
  if (checks.some((c) => c.status !== "PASS")) score = Math.min(score, 99);
  return score;
}

export function verify(anchor, leafSet, priorHeadHash = null, expectedHeadHash = null) {
  const checks = [];
  const isV2 = Boolean(anchor && anchor.version === 2);
  if (isV2) {
    checks.push(check("anchors-present", "PASS", "Anchor and leaf-set objects were loaded and parsed."));
    const orderOk = Array.isArray(anchor.table_order) && anchor.table_order.join(",") === TABLES.join(",");
    checks.push(check("v2-version", orderOk ? "PASS" : "FAIL",
      orderOk ? "Anchor declares v2 with canonical table_order=" + anchor.table_order.join(",") + "."
        : "Anchor table_order does not match canonical five-table order."));
  }
  const slugOk = Boolean(anchor?.cycle_slug && anchor.cycle_slug === leafSet?.cycle_slug
    && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(anchor.cycle_slug));
  checks.push(check("cycle-pairing", slugOk ? "PASS" : "FAIL",
    slugOk ? `Anchor and leaves share exact cycle slug ${anchor.cycle_slug}.`
      : "Anchor and leaf-set cycle slug mismatch; pair strictly by exact cycle slug, never by newest timestamp."));

  const leaves = Array.isArray(leafSet?.leaves) ? leafSet.leaves : [];
  const countOk = leaves.length > 0 && leaves.length === anchor.leaf_count;
  const digestOk = !anchor.anchor_sha256 || anchor.anchor_sha256 === canonicalSha256(anchorPayload(anchor));
  checks.push(check("leaf-set-integrity", countOk && digestOk ? "PASS" : "FAIL",
    countOk && digestOk
      ? `Leaf set has ${leaves.length} leaves matching anchor.leaf_count; anchor digest is consistent.`
      : `Leaf count ${leaves.length} != anchor.leaf_count ${anchor.leaf_count}, or anchor digest mismatch.`));

  const recomputedRoot = merkleRoot(leaves);
  const rootOk = recomputedRoot === anchor.merkle_root && recomputedRoot === leafSet.merkle_root && Boolean(anchor.merkle_root);
  checks.push(check("merkle-root", rootOk ? "PASS" : "FAIL",
    rootOk ? `Recomputed Merkle root ${recomputedRoot.slice(0, 16)}... matches committed root.`
      : `Recomputed Merkle root ${recomputedRoot.slice(0, 16)}... != anchor root ${String(anchor.merkle_root).slice(0, 16)}...; leaf set was altered.`));

  if (isV2) {
    const tableFail = [];
    const fpFail = [];
    for (const table of anchor.table_order) {
      const expectedRoot = anchor.tables?.[table]?.merkle_root || "";
      const expectedFp = anchor.tables?.[table]?.leaf_sha256 || "";
      const tLeaves = leafSet.table_leaves?.[table] || [];
      if (!tLeaves.length || merkleRoot(tLeaves) !== expectedRoot) tableFail.push(table);
      if (!tLeaves.length || leafFingerprint(tLeaves) !== expectedFp) fpFail.push(table);
    }
    checks.push(check("per-table-merkle-roots", tableFail.length ? "FAIL" : "PASS",
      tableFail.length ? "Table Merkle root mismatch for: " + tableFail.join(", ") : "All declared table Merkle roots recomputed and matched."));
    checks.push(check("leaf-set-fingerprints", fpFail.length ? "FAIL" : "PASS",
      fpFail.length ? "Leaf-set fingerprint mismatch for: " + fpFail.join(", ") : "All table leaf-set fingerprints matched."));
    const declaredRoots = anchor.table_order.map((t) => anchor.tables?.[t]?.merkle_root || "");
    const aggOk = Boolean(anchor.merkle_root_all) && aggregateMerkleRoot(declaredRoots) === anchor.merkle_root_all;
    checks.push(check("aggregate-merkle-root", aggOk ? "PASS" : "FAIL",
      aggOk ? "Aggregate merkle_root_all matched table roots." : "Aggregate merkle_root_all does not match Merkle root over table roots."));
  }

  const anchorEventsId = anchor.tables?.events?.max_id ?? anchor.tables?.events?.last_id ?? anchor.v1_max_id ?? null;
  const eventsRows = leafSet.table_rows?.events || [];
  let cursorDrift = Boolean(eventsRows.length && anchorEventsId !== null && eventsRows[eventsRows.length - 1].id !== anchorEventsId);
  if (!cursorDrift && !eventsRows.length && anchorEventsId !== null && anchorEventsId > 0) {
    const evLeaves = leafSet.table_leaves?.events || [];
    if (evLeaves.length && evLeaves.length !== anchorEventsId) cursorDrift = true;
  }
  const priorHash = priorHeadHash || expectedHeadHash;
  const headCanBeVerified = priorHash !== null && priorHash !== undefined && !cursorDrift;
  if (!headCanBeVerified) {
    const detail = cursorDrift ? "cursor drift: head check skipped; telemetry-chain is partial, not a pass"
      : "missing prior head hash: head check skipped; telemetry-chain is partial, not a pass";
    checks.push(check("head-hash-chain", "WARN", detail, true));
    checks.push(check("telemetry-chain", "WARN", detail, true));
  } else {
    const derivedHead = deriveHeadHash(priorHeadHash, recomputedRoot);
    const headOk = derivedHead === anchor.head_hash && (expectedHeadHash === null || expectedHeadHash === anchor.head_hash);
    checks.push(check("head-hash-chain", headOk ? "PASS" : "FAIL",
      headOk ? `Head hash ${anchor.head_hash.slice(0, 16)}... chains to prior head and recomputed Merkle root.`
        : "Anchor head hash does not chain to prior head hash and recomputed Merkle root."));
    const chainErrors = [];
    const anchorHead = anchor.tables?.events?.head_hash || anchor.head_hash;
    for (const [table, rows] of Object.entries(leafSet.table_rows || {})) {
      if (!rows.length) continue;
      const res = recomputeTableChain(rows, table);
      if (res.mismatches.length) chainErrors.push(`${table}: canonical row chain mismatch at row(s) ${res.mismatches.join(",")}`);
      if (table === "events") {
        if (anchorHead && res.last_chain_hash !== anchorHead) chainErrors.push("events terminal chain_hash != anchor head_hash");
        if (res.expected_last_chain_hash !== res.last_chain_hash) chainErrors.push("events chain_hash does not equal canonical rehash");
      }
    }
    checks.push(check("telemetry-chain", chainErrors.length ? "FAIL" : "PASS",
      chainErrors.length ? chainErrors.join("; ") : "Canonical row chains and head-hash continuity verified."));
  }
  if (isV2) {
    checks.push(check("dual-signature", "WARN", "signature material not provided; integrity verified from S3 anchor only", true));
  }
  const score = scoreOf(checks);
  const verdict = checks.some((c) => c.status === "FAIL") ? "FAIL"
    : checks.some((c) => c.status === "WARN") || score < 85 ? "WARN" : "PASS";
  return {
    checks,
    score,
    verdict,
    cycle_slug: anchor.cycle_slug,
    recomputed_root: recomputedRoot,
    committed_root: anchor.merkle_root,
    trust_boundary: "AttestKit proves the integrity of telemetry once written to the off-host S3 anchor, that committed leaves match the Merkle root/head hash, and that the anchored chain is continuous. It does NOT prove the host was uncompromised before writing telemetry. It does NOT prove a canary fired if no telemetry was generated. It does NOT enforce immutability itself; S3 Object Lock in an independent account is assumed.",
  };
}
