// AttestMesh browser graph executor.
// Loads the published agent-manifest.json and network.agentic.json and runs the
// front agent graph client-side against the site router (/api/llm), executing
// grounded local site actions over synthetic sanitized fixtures.

import { getAction, getActionDefinitions, setConfirmHandler, getRuntimeState } from "./site-actions.js";
import { routeChat } from "./demo-router.js";

const $ = (id) => document.getElementById(id);
const messagesEl = $("messages");
const inputEl = $("ns-input");
const sendEl = $("ns-send");
const statusEl = $("status-line");
const routerBadge = $("router-badge");
const killBadge = $("kill-badge");

let manifest = null;
let network = null;
let frontAgent = null;
let routerUrl = "/api/llm";
let modelName = "attestmesh-guardian-v1";
let maxSteps = 12;
let busy = false;
const history = [];

function addMessage(role, text, meta = role) {
  const div = document.createElement("div");
  div.className = "msg msg-" + (role === "user" ? "user" : role === "tool" ? "tool" : "assistant");
  const m = document.createElement("div");
  m.className = "msg-meta";
  m.textContent = meta;
  const b = document.createElement("div");
  b.className = "msg-body";
  b.textContent = text;
  div.append(m, b);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

function setStatus(text) { statusEl.textContent = text; }

function renderEvidence(result) {
  if (result.action === "attest_verify" && result.score !== undefined) {
    $("score-num").textContent = String(result.score);
    $("score-num").className = "score-num " + result.verdict.toLowerCase();
    $("verdict-label").textContent = `${result.verdict} · ${result.cycle_slug}${result.tamper_simulation ? " · single-leaf tamper" : ""}`;
    $("host-view").textContent = result.host_console_view;
    $("ev-cycle").textContent = result.cycle_slug;
    $("ev-root").textContent = result.committed_root ? result.committed_root.slice(0, 20) + "..." : "—";
    $("ev-recomputed").textContent = result.recomputed_root ? result.recomputed_root.slice(0, 20) + "..." : "—";
    const list = $("checks-list");
    list.replaceChildren();
    for (const c of result.checks) {
      const li = document.createElement("li");
      const tag = document.createElement("span");
      tag.className = "s-" + c.status.toLowerCase();
      tag.textContent = c.status;
      const txt = document.createElement("span");
      txt.textContent = c.name + " — " + c.detail;
      li.append(tag, txt);
      list.appendChild(li);
    }
    if (result.trust_boundary) $("boundary-text").textContent = result.trust_boundary;
  } else if (result.action === "canary_summary") {
    $("ev-rows").textContent = `${result.total_rows} synthetic rows (${result.canary_principal})`;
  } else if (result.action === "kill_switch") {
    killBadge.textContent = result.status === "cancelled"
      ? "Kill switch: declined (nothing ran)"
      : "Kill switch: simulation engaged";
  }
}

function wireKillDialog() {
  const dialog = $("kill-dialog");
  const argsEl = $("kill-args");
  const noBtn = $("kill-no");
  const yesBtn = $("kill-yes");
  setConfirmHandler((preview) => new Promise((resolve) => {
    argsEl.textContent = JSON.stringify(preview, null, 2);
    let settled = false;
    const finish = (approved) => {
      if (settled) return;
      settled = true;
      noBtn.removeEventListener("click", onNo);
      yesBtn.removeEventListener("click", onYes);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onClose);
      if (dialog.open) dialog.close();
      resolve(approved);
    };
    const onNo = () => finish(false);
    const onYes = () => finish(true);
    const onCancel = (event) => { event.preventDefault(); finish(false); };
    const onClose = () => finish(false);
    noBtn.addEventListener("click", onNo);
    yesBtn.addEventListener("click", onYes);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onClose);
    if (!dialog.open) dialog.showModal();
    noBtn.focus();
  }));
}

function buildToolDefinitions() {
  return getActionDefinitions().map((def) => ({
    type: "function",
    effect: def.effect,
    irreversible: def.irreversible === true,
    function: {
      name: "website_" + def.name,
      description: def.description,
      parameters: def.inputSchema,
      effect: def.effect,
    },
  }));
}

function systemPrompt() {
  const instructions = frontAgent?.instructions || "You are the AttestMesh guardian.";
  return instructions + "\nPublished network: attestmesh. Front agent: attestmesh_guardian. " +
    "Use only the site actions offered in this request. Show argument values when asking the visitor about an irreversible action.";
}

async function callRouter(body) {
  try {
    const res = await fetch(routerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error("Router HTTP " + res.status);
    const answer = await res.json();
    if (!answer || !Array.isArray(answer.choices) || !answer.choices.length) throw new Error("Empty router reply");
    return answer;
  } catch (err) {
    routerBadge.textContent = "Deterministic offline demo";
    setStatus("Router unavailable (" + String(err.message || err) + "); using deterministic offline demo mode");
    return routeChat(body);
  }
}

async function executeToolCall(tc) {
  const fn = tc?.function || {};
  const name = String(fn.name || "");
  const action = getAction(name);
  let args = {};
  try { args = fn.arguments ? JSON.parse(fn.arguments) : {}; } catch { args = {}; }
  if (!action) {
    return { ok: false, status: "error", reason: "Unknown action: " + name };
  }
  addMessage("tool", `${name}(${JSON.stringify(args)})`, "Site action call · " + action.effect);
  setStatus("Running " + action.name + (action.effect === "irreversible" ? " (awaiting visitor decision)" : "..."));
  try {
    const result = await action.execute(args);
    renderEvidence(result);
    addMessage("tool", JSON.stringify(result, null, 2), "Result · " + (result?.status || "ok"));
    return result;
  } catch (err) {
    const result = { ok: false, status: "error", reason: String(err?.message || err) };
    addMessage("tool", JSON.stringify(result), "Error");
    return result;
  }
}

async function runTurn(userText) {
  if (busy) return;
  busy = true;
  sendEl.disabled = true;
  try {
    addMessage("user", userText, "Visitor");
    history.push({ role: "user", content: userText });
    const tools = buildToolDefinitions();
    const messages = [{ role: "system", content: systemPrompt() }, ...history];
    let steps = 0;
    while (steps < maxSteps) {
      steps++;
      setStatus("Model request " + steps + " of " + maxSteps);
      const body = { model: modelName, messages, tools, tool_choice: "auto", stream: false };
      const answer = await callRouter(body);
      const choice = answer.choices[0] || {};
      const msg = choice.message || {};
      const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (calls.length) {
        messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
        history.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
        for (const tc of calls) {
          const result = await executeToolCall(tc);
          const toolMsg = {
            role: "tool",
            tool_call_id: tc.id || "call_" + steps,
            name: tc?.function?.name || "",
            content: JSON.stringify(result),
          };
          messages.push(toolMsg);
          history.push(toolMsg);
        }
        if (choice.finish_reason === "tool_calls" || choice.finish_reason === "length") continue;
        continue;
      }
      const finalText = typeof msg.content === "string" && msg.content.trim()
        ? msg.content : "No answer returned by the router.";
      history.push({ role: "assistant", content: finalText });
      addMessage("assistant", finalText, "AttestMesh guardian");
      setStatus("Turn complete · synthetic fixtures only · no live AWS calls");
      return;
    }
    const fallback = "Step limit reached (" + maxSteps + "); review the evidence panel above.";
    history.push({ role: "assistant", content: fallback });
    addMessage("assistant", fallback, "AttestMesh guardian");
    setStatus("Step limit reached");
  } finally {
    busy = false;
    sendEl.disabled = false;
    inputEl.focus();
  }
}

function submitInput() {
  const text = inputEl.value.trim();
  if (!text || busy) return;
  inputEl.value = "";
  void runTurn(text);
}

async function init() {
  wireKillDialog();
  try {
    const [mRes, nRes] = await Promise.all([
      fetch("./agent-manifest.json", { cache: "no-store" }),
      fetch("./network.agentic.json", { cache: "no-store" }),
    ]);
    manifest = await mRes.json();
    network = await nRes.json();
    const entry = manifest.networks[0];
    modelName = network.llm_config?.model_name || "attestmesh-guardian-v1";
    maxSteps = Number(network.max_steps || 12);
    routerUrl = manifest.llm_router?.base_url || "/api/llm";
    frontAgent = network.tools.find((t) => t.name === entry.front_man) || network.tools[0];
    routerBadge.textContent = "Router: " + routerUrl + " (off-visitor)";
    setStatus("Published graph loaded · " + network.tools.length + " definitions · offline fixtures ready");
  } catch (err) {
    setStatus("Could not load published graph: " + String(err?.message || err) + "; using built-in demo defaults");
    frontAgent = { instructions: "You are the AttestMesh guardian." };
  }
}

sendEl.addEventListener("click", submitInput);
inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitInput(); }
});
for (const chip of document.querySelectorAll("[data-prompt]")) {
  chip.addEventListener("click", () => {
    inputEl.value = chip.getAttribute("data-prompt") || "";
    submitInput();
  });
}
void init();
