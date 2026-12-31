// Deterministic offline model router for AttestMesh.
// Returns OpenAI chat-completions shaped replies so the browser graph executor
// follows exactly the same wire contract as a real /api/llm Bedrock router.
// No keys, no network, no randomness.

export function routeChat(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const tools = Array.isArray(body?.tools) ? body.tools : [];
  const lastUser = [...messages].reverse().find((m) => m?.role === "user");
  const text = typeof lastUser?.content === "string" ? lastUser.content : "";
  const lower = text.toLowerCase();
  const called = [];
  for (const m of messages) {
    if (m?.role === "tool" && typeof m.name === "string") called.push(m.name.replace(/^website_/, ""));
  }
  const available = new Set(tools.map((t) => String(t?.function?.name || t?.name || "").replace(/^website_/, "")));
  const toolNames = [...available].sort();

  let next = null;
  let args = {};

  if (toolNames.length && called.length < toolNames.length) {
    const wantsKill = /\b(kill|switch|shutdown|disable|stop|irreversible)\b/.test(lower);
    const wantsCanary = /\b(canary|summar|telemetry|event|alert)\b/.test(lower);
    const wantsTamper = /\b(tamper|edit|attack|100|58|single.leaf)\b/.test(lower);

    if (!called.includes("attest_verify") && !wantsKill && !wantsCanary) {
      next = "attest_verify";
      args = { cycle_slug: "cyc-003", tamper: false };
    } else if (wantsTamper && !called.includes("attest_verify:tamper")) {
      next = "attest_verify";
      args = { cycle_slug: "cyc-003", tamper: true };
    } else if (available.has("canary_summary") && !called.includes("canary_summary")) {
      next = "canary_summary";
      args = { cycle_slug: "cyc-003" };
    } else if (wantsKill && available.has("kill_switch") && !called.includes("kill_switch")) {
      next = "kill_switch";
      args = { target: "canary-lab-demo", reason: text.slice(0, 160) || "Visitor requested kill switch", mode: "simulation" };
    } else if (!called.includes("attest_verify")) {
      next = "attest_verify";
      args = { cycle_slug: "cyc-003", tamper: false };
    } else if (available.has("kill_switch") && !called.includes("kill_switch") && lower.includes("finish")) {
      next = "kill_switch";
      args = { target: "canary-lab-demo", reason: text.slice(0, 160) || "Visitor requested kill switch", mode: "simulation" };
    }
  }

  const base = {
    id: "chatcmpl-attestmesh-demo",
    object: "chat.completion",
    created: 1767225600,
    model: body?.model || "attestmesh-guardian-v1",
  };

  if (next) {
    const toolName = `website_${next}`;
    return {
      ...base,
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_attestmesh_demo",
                type: "function",
                function: { name: toolName, arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      ],
    };
  }

  const results = messages.filter((m) => m?.role === "tool").map((m) => ({
    name: m.name,
    content: typeof m.content === "string" ? m.content : "",
  }));
  const verified = results.filter((r) => r.name === "website_attest_verify").at(-1);
  const summary = results.filter((r) => r.name === "website_canary_summary").at(-1);
  const kill = results.filter((r) => r.name === "website_kill_switch").at(-1);
  const lines = [];
  if (verified) {
    try {
      const v = JSON.parse(verified.content);
      lines.push(`Attest verify (${v.cycle_slug || "cyc-003"}): score ${v.score}/100, verdict ${v.verdict}.`);
      if (v.recomputed_root && v.committed_root) {
        lines.push(`Recomputed root ${v.recomputed_root.slice(0, 16)}... vs committed ${v.committed_root.slice(0, 16)}...`);
      }
    } catch { lines.push("Attest verify returned a result."); }
  }
  if (summary) {
    try {
      const s = JSON.parse(summary.content);
      lines.push(`Canary summary: ${s.total_rows ?? 0} synthetic rows across ${s.cycles?.length ?? 0} cycles; latest ${s.latest_cycle || "cyc-003"}.`);
    } catch { lines.push("Canary summary returned a result."); }
  }
  if (kill) {
    try {
      const k = JSON.parse(kill.content);
      lines.push(k.status === "cancelled"
        ? "Kill switch: cancelled by visitor, nothing was executed."
        : "Kill switch: simulated in offline demo mode, no external systems touched.");
    } catch { lines.push("Kill switch returned a result."); }
  }
  lines.push("Trust boundary: anchored integrity after write is proved; host cleanliness before write and canary firing are not.");
  return {
    ...base,
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: { role: "assistant", content: lines.join("\n") },
      },
    ],
  };
}
