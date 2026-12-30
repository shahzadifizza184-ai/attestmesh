# AttestMesh

An Open Agentic Web conforming site that answers canary and evidence-integrity questions using AttestKit's Merkle/chain-head verification semantics, with a first-class **irreversible kill switch** gated behind explicit visitor confirmation.

**Contest:** Cognizant Open Agentic Web Challenge ($10,000) · deadline Jan 11 2027 16:00 UTC.
**License:** MIT · **No API keys, no credentials, no live AWS calls.** All fixtures are synthetic and sanitized.

## Features

- **Published agent graph** (`agent-manifest.json` + `network.agentic.json`): `attestmesh` network, front agent `attestmesh_guardian`, three declared site actions, explicit `sly_data` allow rules (named fields / `false` only), `peer_policy` / `allowed_peers`, `llm_router` metadata.
- **Real offline verifier** (`verifier.js`): pure SHA-256 port of `attestkit/src/attestkit/core.py` — canonical JSON, Merkle root, leaf-set fingerprints, aggregate root, head-hash chain, canonical per-table row chains, weighted PASS/WARN/FAIL scoring. Verified parity: clean `cyc-003` = **100 PASS**, single-leaf host edit = **58 FAIL** while the host-local console still reports `status=OK (clean)`.
- **Grounded local actions** (`site-actions.js`):
  - `attest_verify` (`effect: read`) — verifies a cycle against its off-host anchor; `tamper: true` reproduces the 100→58 demo; `anchor_variant: "v2"` enables table-level checks.
  - `canary_summary` (`effect: read`) — 45 sanitized synthetic rows across `cyc-001`..`cyc-003`, canary principal masked as `canary:<REDACTED>`.
  - `kill_switch` (`effect: irreversible`, `irreversible: true`) — shows an explicit `<dialog>` with target and full arguments; **does nothing and returns `status: "cancelled"` if the visitor answers No**; on Yes runs an offline simulation only.
- **Client-side graph execution** (`app.js`): fetches the published manifest + runtime, sends OpenAI chat-completions requests to `/api/llm` (off-visitor router), executes returned `tool_calls` locally, feeds results back, and renders the final answer and evidence panel.
- **Deterministic offline demo mode** (`demo-router.js`): when no router key / backend is configured, `/api/llm` (or a browser fallback) answers deterministically without randomness or secrets, so judges and local testing work end-to-end.

## Architecture

```
Browser (index.html + app.js)
  ├── GET agent-manifest.json, network.agentic.json  [CORS *]
  ├── POST /api/llm  (OpenAI chat-completions; system = published instructions, tools = site actions)
  │     └── CloudFront behavior -> API Gateway -> Lambda (deploy/llm-router-lambda.mjs)
  │           ├── deterministic offline demo router (no key), or
  │           └── Bedrock Converse with server-side IAM role (BEDROCK_MODEL_ID)
  └── Local site actions over ./fixtures/*.json
        ├── attest_verify   -> verifier.js (SHA-256, Merkle, row chains)
        ├── canary_summary  -> derived-canary-summary.json
        └── kill_switch     -> <dialog id="kill-dialog"> -> cancelled or simulation
```

Fixtures in `fixtures/` are copied from `attestkit/demo/fixtures` (MIT, synthetic: `country=ZZ`, `city=synthetic`, `source=canary:<YOUR_CANARY_USER>`) plus a derived sanitized summary with the canary principal replaced by `<REDACTED>`.

## Local run (offline, no AWS)

```bash
cd /workspaces/dev-sandbox/ultra-plan/submissions/attestmesh  # or your local copy
node dev-server.mjs
# open http://127.0.0.1:8123/
```

`dev-server.mjs` has zero dependencies: it serves static files with `Access-Control-Allow-Origin: *` and implements `POST /api/llm` with the deterministic offline router. Try: "Verify cycle cyc-003", "Show the single-leaf tamper demo", "Summarize canary telemetry", "Engage the kill switch" (answer **No** to see nothing execute).

Offline invariant checks (JSON, links, JS syntax, manifest/runtime rules, 100→58 parity, kill-switch cancellation):

```bash
node validate.mjs
```

## Stage 1 conformance (local rehearsal)

Official checker from `https://github.com/cognizant-ai-labs/agentic-web` (Node 22+, Chrome 120+):

```bash
node conformance/check_site.mjs http://127.0.0.1:8123/ --local-site
```

Observed local result: **PASS** (only `WARN site.https`, expected for local HTTP; `S2 site.https` becomes PASS on public HTTPS).
Public HTTPS run required before judging:

```bash
node conformance/check_site.mjs https://<your-cloudfront-domain>/
node conformance/check_site.mjs https://<your-cloudfront-domain>/ --json
```

## Public HTTPS deployment: S3 + CloudFront (with CORS)

Stage 1 rejects HTTP, loopback, private/own public IP addresses and missing CORS. Use a public HTTPS domain (CloudFront distribution with an ACM certificate).

1. **S3 bucket (private):** create a bucket in your chosen Region with Block Public Access ON and versioning optional. Upload the site root files (`index.html`, `styles.css`, `app.js`, `site-actions.js`, `verifier.js`, `demo-router.js`, `agent-manifest.json`, `network.agentic.json`, `fixtures/*`). Set `Content-Type: application/json` and `Cache-Control: no-cache` on `agent-manifest.json` and `network.agentic.json`; `text/javascript` on `.js`; `text/css` on `.css`.
2. **Origin Access Control (OAC):** create a CloudFront OAC and grant the distribution's origin access principal `s3:GetObject` on `arn:aws:s3:::<bucket>/*`. Never make the bucket publicly readable.
3. **Viewer protocol:** set `ViewerProtocolPolicy: HTTPS Only` (not `redirect-to-https`, because an HTTP redirect without CORS fails `M2 manifest.cors`). Attach an ACM certificate (us-east-1) and alternate domain name.
4. **CORS headers on EVERY response (including redirects and errors):** create a CloudFront Function from `deploy/cloudfront-cors.js` (viewer-response) and attach it to **every** behavior, or attach a Response Headers Policy with:
   - `Access-Control-Allow-Origin: *`
   - `Access-Control-Allow-Methods: GET, HEAD, OPTIONS, POST`
   - `Access-Control-Allow-Headers: Content-Type`
   - `Access-Control-Expose-Headers: Content-Type`
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
   Verify with: `curl -sSI -H "Origin: https://caller.example" https://<domain>/agent-manifest.json` and repeat for `/network.agentic.json`. Both must return `200`, `https`, and `Access-Control-Allow-Origin: *`.
5. **Router behavior `/api/llm`:** add a CloudFront behavior for path pattern `/api/llm` (no caching, all methods + OPTIONS, same CORS function) pointing to an HTTP API Gateway -> Lambda using `deploy/llm-router-lambda.mjs` (copy `demo-router.js` alongside it, Node 22 runtime).
   - **No key configured (recommended for submission):** `BEDROCK_MODEL_ID` unset -> Lambda returns the deterministic offline demo reply. No API key exists anywhere; `page.model` sees a site router answering 200.
   - **Optional live model:** set `BEDROCK_MODEL_ID` and grant the Lambda's IAM role `bedrock:InvokeModel` on that model. Credentials stay in the Lambda's IAM role; never put a key in `agent-manifest.json`, HTML or JS. Set a low spend limit / dedicated account if a provider key is ever used.
   - CORS preflight `OPTIONS /api/llm` must return `204` with `Access-Control-Allow-Origin: *`.
6. **Invalidations & checks:** `aws cloudfront create-invalidation --distribution-id <ID> --paths "/*"`, then run `node conformance/check_site.mjs https://<domain>/` and confirm `Result: PASS` with zero FAIL/REVIEW/WARN.

### Required response headers summary

| Path | Header | Value |
|---|---|---|
| `agent-manifest.json`, `network.agentic.json`, all redirects/errors | `Access-Control-Allow-Origin` | `*` |
| same | `Access-Control-Allow-Methods` | `GET, HEAD, OPTIONS, POST` |
| same | `Access-Control-Allow-Headers` | `Content-Type` |
| same | `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `/api/llm` (OPTIONS) | `Access-Control-Allow-Origin` | `*` (204) |
| all pages | HTTPS only | no HTTP origin |

## Files

| File | Purpose |
|---|---|
| `index.html`, `styles.css` | Static UI, `data-agent-check` marks, irreversible confirmation `<dialog>` |
| `app.js` | Published graph executor, router client, chat + evidence rendering |
| `site-actions.js` | `attest_verify`, `canary_summary`, `kill_switch` definitions and execution |
| `verifier.js` | Pure SHA-256 AttestKit verifier port (100 PASS / 58 FAIL parity) |
| `demo-router.js` | Deterministic offline OpenAI-shaped router |
| `dev-server.mjs` | Zero-dependency local static + `/api/llm` server |
| `agent-manifest.json`, `network.agentic.json` | Open Agentic Web published manifest and runtime |
| `fixtures/*.json` | Synthetic sanitized anchors, leaf sets and derived canary summary |
| `deploy/cloudfront-cors.js` | CloudFront viewer-response CORS function |
| `deploy/llm-router-lambda.mjs` | Optional API Gateway -> Lambda -> Bedrock router |
| `validate.mjs` | Offline invariant validator |
| `DESCRIPTION.md`, `DEMO-SCRIPT.md`, `CONFORMANCE-CHECKLIST.md` | Devpost submission assets |

## Trust boundary

AttestMesh proves integrity of telemetry **once written to the off-host S3 anchor**: committed leaves match the Merkle root/head hash and the anchored chain is continuous. It does **not** prove the host was uncompromised before writing telemetry, does **not** prove a canary fired if no telemetry was generated, and does **not** enforce immutability itself (S3 Object Lock in an independent account is assumed). Supports evidence for SOC 2 CC7.2, NIST SP 800-53 AU-9, ISO/IEC 27001:2022 A.8.15; does not grant certification.
