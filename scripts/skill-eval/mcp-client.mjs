import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_CLOSE_TIMEOUT_MS = 2_000;

/**
 * Lightweight newline-delimited JSON-RPC client for `blood-fallow mcp` (or mock MCP servers),
 * with bounded request/shutdown timeouts and strict protocol error handling.
 */
export const startMcpClient = ({
  command,
  args,
  cwd,
  tracePath,
  env = process.env,
  requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
}) => {
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });

  let nextId = 1;
  const pending = new Map();
  let stderrText = "";
  let closedError = null;

  const failAllPending = (error) => {
    if (closedError === null) closedError = error;
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pending.clear();
  };

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrText += chunk;
  });

  child.on("error", (error) => {
    failAllPending(new Error(`MCP server spawn error: ${error.message}`));
  });

  child.stdin.on("error", (error) => {
    if (error?.code === "EPIPE") return;
    failAllPending(new Error(`MCP server stdin error: ${error.message}`));
  });

  const rl = createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    if (line.trim() === "") return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      failAllPending(new Error(`MCP server emitted malformed JSON: ${line.slice(0, 200)}`));
      return;
    }
    if (message.id !== undefined && pending.has(message.id)) {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    }
  });

  child.on("exit", (code, signal) => {
    failAllPending(
      new Error(`MCP server exited early (code=${code}, signal=${signal}): ${stderrText.trim()}`),
    );
  });

  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (closedError !== null) {
        reject(closedError);
        return;
      }
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${requestTimeoutMs}ms`));
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
      child.stdin.write(`${payload}\n`);
    });

  const initialize = async () => {
    const resp = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "blood-fallow-skill-eval", version: "1.0.0" },
    });
    if (resp.error) {
      throw new Error(
        `MCP initialize failed (${resp.error.code}): ${resp.error.message ?? "unknown error"}`,
      );
    }
    if (!resp.result || typeof resp.result !== "object") {
      throw new Error("MCP initialize returned malformed result");
    }
    return resp;
  };

  const listTools = async () => {
    const resp = await request("tools/list", {});
    if (resp.error) {
      throw new Error(
        `MCP tools/list failed (${resp.error.code}): ${resp.error.message ?? "unknown error"}`,
      );
    }
    if (!Array.isArray(resp.result?.tools)) {
      throw new Error("MCP tools/list returned malformed tools array");
    }
    const tools = resp.result.tools;
    appendFileSync(
      tracePath,
      `${JSON.stringify({ type: "mcp_tools_list", toolNames: tools.map((t) => t.name) })}\n`,
      "utf8",
    );
    return tools;
  };

  const callTool = async (name, toolArgs = {}) => {
    const resp = await request("tools/call", { name, arguments: toolArgs });
    const entry = {
      type: "mcp_tool_call",
      tool: name,
      args: toolArgs,
      protocolError: resp.error ?? null,
      isError: Boolean(resp.result?.isError),
      structuredContent: resp.result?.structuredContent ?? null,
      content: resp.result?.content ?? null,
    };
    appendFileSync(tracePath, `${JSON.stringify(entry)}\n`, "utf8");
    return entry;
  };

  const listResources = async () => {
    const resp = await request("resources/list", {});
    const entry = {
      type: "mcp_resources_list",
      protocolError: resp.error ?? null,
      resources: resp.result?.resources ?? [],
    };
    appendFileSync(tracePath, `${JSON.stringify(entry)}\n`, "utf8");
    return entry;
  };

  const listResourceTemplates = async () => {
    const resp = await request("resources/templates/list", {});
    const entry = {
      type: "mcp_resource_templates_list",
      protocolError: resp.error ?? null,
      resourceTemplates: resp.result?.resourceTemplates ?? [],
    };
    appendFileSync(tracePath, `${JSON.stringify(entry)}\n`, "utf8");
    return entry;
  };

  const readResource = async (uri) => {
    const resp = await request("resources/read", { uri });
    const entry = {
      type: "mcp_resources_read",
      uri,
      protocolError: resp.error ?? null,
      contents: resp.result?.contents ?? [],
    };
    appendFileSync(tracePath, `${JSON.stringify(entry)}\n`, "utf8");
    return entry;
  };

  const close = () =>
    new Promise((resolve) => {
      rl.close();
      if (child.exitCode !== null || child.signalCode !== null) {
        failAllPending(new Error("MCP client closed"));
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
      }, closeTimeoutMs);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      child.stdin.end();
    });

  return {
    initialize,
    listTools,
    callTool,
    listResources,
    listResourceTemplates,
    readResource,
    close,
  };
};
