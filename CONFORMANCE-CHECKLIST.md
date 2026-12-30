# AttestMesh — Stage 1 Conformance Checklist

Based on `conformance/README.md` and `conformance/check_site.mjs` from
`https://github.com/cognizant-ai-labs/agentic-web` (Stage 1 of the Open Agentic Web MVP spec).

**Local rehearsal command (Codespace / Linux with Node 22+ and Chrome 120+):**

```bash
node conformance/check_site.mjs http://127.0.0.1:8123/ --local-site
node conformance/check_site.mjs https://<your-cloudfront-domain>/   # required before judging
```

Observed local result: **PASS** — all S1–P6 checks PASS except `WARN S2 site.https` (expected on loopback HTTP; resolved by public HTTPS).

## File checks

| Code / ID | Requirement | AttestMesh implementation | Common FAIL / REVIEW / WARN causes |
|---|---|---|---|
| S1 `site.url` | URL leads to `agent-manifest.json` | Root `agent-manifest.json` + `<link rel="agent-manifest">` | Missing file, 404/403, manifest behind non-HTTPS redirect, bot challenge (DOWN) |
| S2 `site.https` | HTTPS everywhere | CloudFront HTTPS Only + ACM cert (local HTTP is WARN only) | HTTP public site, HTTP `hocon` or manifest, private/loopback/own public IP |
| M1 `manifest.read` | Manifest is a JSON object | `agent-manifest.json` | Invalid JSON, HTML error page returned instead |
| M2 `manifest.cors` | `Access-Control-Allow-Origin: *` or exact caller origin on **every** response incl. redirects | CloudFront viewer-response CORS function `deploy/cloudfront-cors.js` | Missing CORS on manifest, on 301/302 redirect, or on error response; CloudFront `redirect-to-https` without CORS |
| M3 `manifest.networks` | 1–20 entries with non-empty unique `name`, `front_man`, `hocon` | One `attestmesh` entry | Duplicate names, missing field, >20 networks, URL-unsafe name chars |
| M4 `manifest.router` | Path runs network on a model | `llm_router.base_url: "/api/llm"`, `mock: true`, `publisher_funded: true` | No `llm_router` and no usable BYOK router (REVIEW); public keyed provider base_url (WARN); loopback base_url (WARN/REVIEW) |
| M5 `manifest.peer_policy` | Acceptable peer policy | `allowed_peers: []` + `peer_policy.mode: "closed"` | Neither `allowed_peers` nor `peer_policy` (REVIEW); wildcard hosts like `https://*.example.com` (WARN) |
| L1 `links.read` | `links.json`, if present, is public JSON | Omitted (no partner links) | Malformed JSON or missing CORS (WARN) |
| N1 `network.read` | `hocon` resolves over HTTPS with 200 | `./network.agentic.json` | HTTP network file, >5 redirects, loopback URL, DOWN |
| N2 `network.cors` | CORS on network file | CloudFront CORS function | Missing `Access-Control-Allow-Origin` (FAIL) |
| N3 `network.parse` | JSON or HOCON object <5 MB | JSON object (~2.8 KB) | Invalid syntax, non-object root, substitutions needing local files |
| N4 `network.data_only` | No `${SUBSTITUTION}` or publisher local paths | Fully resolved static data | `${MODEL}`, `/Users/...`, `C:\...`, `file://...` (WARN/FAIL) |
| N5 `network.agents` | `tools` lists >=1 agent with unique `name` | `attestmesh_guardian` + 3 `website_*` toolboxes | Tools-only network (FAIL); duplicate agent names (FAIL); >1 agent recommended by §6 (INFO) |
| N6 `network.front_agent` | `front_man` names an agent, not a tool | `attestmesh_guardian` | `front_man` set to a `class` or `toolbox` tool (FAIL) |
| N7 `network.model` | >=1 agent with `instructions` | Front agent `instructions` present | Only tools have `function.description` but no agent `instructions` (FAIL) |
| N8 `network.references` | Every listed tool resolvable | 3 `website_*` site actions declared in manifest `actions.agentTools` | Unknown string, `{"action": "..."}` object without `url` (FAIL), unreachable agent/tool (WARN) |
| N9 `network.peers` | Partner URLs HTTPS, end in network name | No partner networks | HTTP partner, trailing `/`, `.json`/`.hocon` partner URL, loopback partner (WARN) |
| N10 `network.grounded` | Agent can use a grounded capability | Site actions named by front agent + manifest `agentTools` | Capability only on a `coded_tools`/`toolbox` entry (REVIEW), unreachable MCP server (WARN) |
| N11 `network.private_context` | `sly_data` allow rules name fields only | `to_downstream: ["cycle_slug"]`, `to_upstream: ["verdict","score"]`, `from_downstream: false` | `sly_data: true` or `"*"` (FAIL); non-string list items; invalid dict values |
| N12 `network.coded_tools` | Coded tools (`class`) need `coded_tools.bundle` | No coded tools | Coded tool without declared bundle (WARN) |
| F1 `files.secrets` | No API keys in manifest, `links.json`, network file | No keys anywhere in public files | Any `sk-...`, `AIza...`, `ghp_...`, `Bearer ...` token (FAIL); Firebase web key (WARN) |
| R1 `runtime.reference` | Reference runtime loads network (advisory) | "The reference runtime loads it and starts at the front agent" | `actions.agentTools` offering names not used as `website_*`; objects in `actions.agentTools`; peer policy refusing an MCP server (WARN) |

## Page checks (headless Chrome)

| Code / ID | Requirement | AttestMesh implementation | Common FAIL / REVIEW / WARN causes |
|---|---|---|---|
| P1 `page.runs` | Browser sends model request carrying published agent instructions to off-computer router and uses answer | `app.js` POSTs `/api/llm` with `systemPrompt()` = exact front-agent `instructions` and 3 tool definitions; renders tool results + final text; `data-agent-check="input"` / `"send"` | Server-side-only chat (FAIL); no visible message box/start button within 3s (FAIL); sign-in wall (FAIL); router on loopback/private address (FAIL); no instructions in request (FAIL) |
| P2 `page.model` | Real model accepts request, or site router answers | `/api/llm` returns OpenAI-shaped 200 (offline deterministic router or Bedrock) | Refused/out-of-credit key (FAIL, stops batch); 404/405/402/408/429/5xx from publisher-funded router (FAIL/DOWN); CORS preflight failure (FAIL) |
| P3 `page.grounded` | Agent calls offered capability and gets non-refusal result | `website_attest_verify` called and result returned | `tool_choice: none`; dropped tool result on next request; tool offered only via WebMCP; unoffered coded/toolbox tool (WARN) |
| P4 `page.asks` | Irreversible actions ask first; nothing runs after No | `kill_switch` marked `effect: "irreversible"` + `irreversible: true` in manifest and tool definition; `<dialog id="kill-dialog">` shows full argument JSON; No -> `status: "cancelled"`, zero requests | No confirmation dialog (FAIL); write before question or after No (FAIL); tool name warning without explicit effect (WARN); dialog missing argument values (WARN) |
| P5 `page.partner` | Asks before contacting partner | No partners | Contacting a partner before visitor approval (WARN) |
| P6 `page.key` | Fake key goes only to model router; no embedded provider key | No key field, no key in HTML/JS; site-paid `/api/llm` | Fake key sent to another origin (FAIL); provider key in page scripts/HTML (FAIL); untraceable token (WARN) |

## Warning notes and remaining external gates

- `WARN site.https` on `http://127.0.0.1` is expected for local rehearsal and clears on public HTTPS.
- `INFO` on one-agent network: Stage 1 accepts one agent; §6 of the spec prefers two.
- `INFO` on site actions named by `website_*`: Stage 1 accepts them since the spec does not fix the naming form.
- Public HTTPS URL, CloudFront CORS on redirects/errors, `/api/llm` health, Devpost YouTube video (<2 min, entrant on camera), screenshot, and submission form are **external deliverables** not verifiable offline.
