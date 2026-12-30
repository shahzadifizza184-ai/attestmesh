// Optional off-visitor /api/llm router for public HTTPS deployment.
// API Gateway (HTTP API, ANY /api/llm) -> Lambda (Node 22) -> this handler.
// With no router key or BEDROCK_MODEL_ID configured it returns the deterministic
// AttestMesh offline demo reply. With BEDROCK_MODEL_ID set, IAM credentials on
// the Lambda role call Bedrock Converse; no key ever reaches the browser.
// Deploy alongside the site files (copy demo-router.js next to this file).
import { routeChat } from "./demo-router.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS, POST",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export const handler = async (event) => {
  if ((event.requestContext?.http?.method || "GET") === "OPTIONS") {
    return { statusCode: 204, headers: CORS, body: "" };
  }
  let body;
  try {
    body = typeof event.body === "string" ? JSON.parse(event.body) : event.body || {};
  } catch {
    return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: { message: "Invalid JSON" } }) };
  }
  if (!process.env.BEDROCK_MODEL_ID) {
    return { statusCode: 200, headers: CORS, body: JSON.stringify(routeChat(body)) };
  }
  // Optional Bedrock forwarding: requires an IAM role with bedrock:InvokeModel.
  const { BedrockRuntimeClient, ConverseCommand } = await import("@aws-sdk/client-bedrock-runtime");
  const client = new BedrockRuntimeClient({});
  const system = body.messages?.filter((m) => m.role === "system").map((m) => ({ text: m.content })) || [];
  const messages = (body.messages || [])
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: [{ text: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }] }));
  const toolConfig = Array.isArray(body.tools) && body.tools.length ? {
    tools: body.tools.map((t) => ({
      toolSpec: {
        name: t.function?.name || t.name,
        description: t.function?.description || t.description || "",
        inputSchema: { json: t.function?.parameters || t.inputSchema || { type: "object", properties: {} } },
      },
    })),
  } : undefined;
  const out = await client.send(new ConverseCommand({
    modelId: process.env.BEDROCK_MODEL_ID,
    system,
    messages,
    toolConfig,
    inferenceConfig: { maxTokens: 512, temperature: 0 },
  }));
  const content = out.output?.message?.content || [];
  const text = content.map((c) => c.text || "").join("\n").trim();
  const toolCalls = content.filter((c) => c.toolUse).map((c, i) => ({
    id: c.toolUse.toolUseId || `call_${i}`,
    type: "function",
    function: { name: c.toolUse.name, arguments: JSON.stringify(c.toolUse.input || {}) },
  }));
  const answer = {
    id: "chatcmpl-attestmesh-router",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: process.env.BEDROCK_MODEL_ID,
    choices: [{
      index: 0,
      finish_reason: toolCalls.length ? "tool_calls" : "stop",
      message: { role: "assistant", content: text || null, tool_calls: toolCalls.length ? toolCalls : undefined },
    }],
  };
  return { statusCode: 200, headers: CORS, body: JSON.stringify(answer) };
};
