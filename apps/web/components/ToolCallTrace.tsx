"use client";

/**
 * Collapsible trace of every tool invocation attached to one assistant
 * message. Handles the AI SDK v7 UI part shape (`type: "tool-<name>"` with
 * `input` / `output` state) as well as the legacy v4 `tool-call` /
 * `tool-result` parts, so the trace keeps rendering if the SDK shape shifts.
 */

type AnyPart = Record<string, unknown>;

interface TraceEntry {
  key: string;
  name: string;
  input: unknown;
  output: unknown;
}

function safeJson(value: unknown): string {
  if (value === undefined || value === null) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function entriesFromParts(parts: unknown[]): TraceEntry[] {
  const entries: TraceEntry[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const p = part as AnyPart;
    const type = typeof p.type === "string" ? p.type : "";

    // AI SDK v5+ / v7: `{ type: "tool-<name>", input?, output?, state }`.
    if (type.startsWith("tool-") && type.length > "tool-".length) {
      const name = type.slice("tool-".length);
      entries.push({
        key: `${type}-${String(p.toolCallId ?? entries.length)}`,
        name,
        input: p.input,
        output:
          p.output !== undefined
            ? p.output
            : p.state === "input"
              ? undefined
              : p.error,
      });
      continue;
    }

    // Legacy v4 shapes: `{ type: "tool-call", toolName, args }` and
    // `{ type: "tool-result", toolName, result }`.
    if (type === "tool-call") {
      entries.push({
        key: `call-${String(p.toolCallId ?? entries.length)}`,
        name: String(p.toolName ?? "tool"),
        input: p.args,
        output: undefined,
      });
    } else if (type === "tool-result") {
      entries.push({
        key: `result-${String(p.toolCallId ?? entries.length)}`,
        name: String(p.toolName ?? "tool"),
        input: undefined,
        output: p.result ?? p.resultContent,
      });
    }
  }
  return entries;
}

export default function ToolCallTrace({ parts }: { parts: unknown[] }) {
  const entries = entriesFromParts(parts ?? []);
  if (entries.length === 0) return null;

  return (
    <div style={{ marginTop: "0.5rem", display: "flex", flexDirection: "column", gap: "0.25rem" }}>
      {entries.map((entry) => (
        <details
          key={entry.key}
          style={{
            border: "1px solid #d0d7de",
            borderRadius: "6px",
            padding: "0.35rem 0.6rem",
            background: "#f6f8fa",
            fontSize: "0.8rem",
          }}
        >
          <summary style={{ cursor: "pointer", color: "#57606a" }}>
            🛠 {entry.name}
          </summary>
          <div style={{ marginTop: "0.4rem" }}>
            <div style={{ fontWeight: 600 }}>input</div>
            <pre style={{ margin: "0.2rem 0 0.5rem", overflowX: "auto", fontSize: "0.75rem" }}>
              {safeJson(entry.input)}
            </pre>
            <div style={{ fontWeight: 600 }}>result</div>
            <pre style={{ margin: "0.2rem 0 0", overflowX: "auto", fontSize: "0.75rem" }}>
              {safeJson(entry.output)}
            </pre>
          </div>
        </details>
      ))}
    </div>
  );
}
