# AttestMesh — <2-minute on-camera browser demo script

**Setup (before recording):** public HTTPS URL open in Chrome at 100% zoom, DevTools Network tab optionally visible, presenter on camera in a corner. No API keys shown. Have the "Tamper demo 100→58" chip ready. Total planned runtime: **1:35**.

| Time | On-screen action | Presenter says (talking head) |
|---|---|---|
| 0:00–0:10 | Show the AttestMesh landing page: guardian console, message box + Send visible, "Router: /api/llm (off-visitor)" badge. | "This is AttestMesh, an Open Agentic Web node. The browser loads the published manifest and runs its agent graph against an off-visitor router — no keys in the page." |
| 0:10–0:25 | Click **Verify cyc-003**. Watch the tool-call trace, then the evidence panel: score **100 PASS**, committed/recomputed roots, green check list. | "Asking to verify cycle 003 calls a real grounded action, `attest_verify`. It recomputes the SHA-256 Merkle root and head-hash chain from synthetic off-host anchor fixtures: 100, PASS." |
| 0:25–0:45 | Click **Tamper demo 100→58**. Point to `host console | cycle=cyc-003 | leaves=15 | status=OK (clean)` while the score turns red **58 FAIL** and `merkle-root` / `head-hash-chain` show FAIL. | "Now one leaf hash is edited on the host. The host's own shape check still reports clean — but independent verification against the untouched anchor drops the score from 100 to 58. Skipped checks are warnings, never passes." |
| 0:45–1:00 | Click **Canary summary**. Show 45 synthetic rows, five tables, canary principal `<REDACTED>`, trust-boundary note. | "`canary_summary` reads only derived, sanitized synthetic rows — no account IDs, no live telemetry, no credentials." |
| 1:00–1:25 | Type "Engage the kill switch for the canary lab" and Send. The `kill_switch` confirmation dialog appears with target and full arguments. Click **No, do not engage**. Show the result `status: cancelled` and the badge "Kill switch: declined (nothing ran)"; briefly flash the Network tab showing no write requests. | "The kill switch is a first-class irreversible action. It must ask me first and show the exact arguments. I answer No — nothing was sent, no state changed, and the agent reports cancelled." |
| 1:25–1:35 | Return to the landing view; hold on the trust-boundary text and URL bar (HTTPS). | "AttestMesh proves anchored integrity after write, not host cleanliness before write. It conforms to Stage 1 of the Open Agentic Web spec. Thanks for watching." |

**Recording checklist**
- Presenter explains on camera (no AI-generated video), total < 2:00, YouTube upload.
- Capture at least one screenshot of the 100→58 FAIL state and one of the kill-switch dialog for Devpost.
- Do not show any AWS console, keys, or live account identifiers on camera.
