"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import ToolCallTrace from "@/components/ToolCallTrace";
import CartPanel from "@/components/CartPanel";

const TOKEN_STORAGE_KEY = "twiggy_token";

/** Tool parts whose results change cart state and should refresh the panel. */
const CART_REFRESH_TOOLS = new Set([
  "add_to_cart",
  "view_cart",
  "place_order",
]);

/**
 * Stable signature of completed cart-affecting tool parts across the whole
 * transcript; whenever it changes the cart panel refetches.
 */
function cartRefreshSignature(messages: UIMessage[]): string {
  const hits: string[] = [];
  for (const message of messages) {
    for (const part of message.parts ?? []) {
      const type = typeof part?.type === "string" ? part.type : "";
      if (!type.startsWith("tool-")) continue;
      const toolName = type.slice("tool-".length);
      if (!CART_REFRESH_TOOLS.has(toolName)) continue;
      const record = part as Record<string, unknown>;
      // Only count parts that actually produced a result (or an error).
      if (record.output !== undefined || record.state === "output-error") {
        hits.push(`${toolName}:${String(record.toolCallId ?? hits.length)}`);
      }
    }
  }
  return hits.join("|");
}

const EXAMPLES = [
  '"Search veg biryani places in Mumbai under ₹300"',
  '"kuch spicy veg chahiye under 300, no peanuts"',
  '"Show my cart" / "place the order" (Genie confirms first)',
];

export default function Home() {
  const [tokenInput, setTokenInput] = useState("");
  const [token, setToken] = useState("");
  const [input, setInput] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const lastSignature = useRef<string>("");

  useEffect(() => {
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      setToken(stored);
      setTokenInput(stored);
    }
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        headers: token
          ? { Authorization: `Bearer ${token}`, "x-eval-token": token }
          : {},
      }),
    [token]
  );

  const { messages, sendMessage, status, error } = useChat({
    transport,
  });

  useEffect(() => {
    const signature = cartRefreshSignature(messages);
    if (signature && signature !== lastSignature.current) {
      lastSignature.current = signature;
      setRefreshKey((k) => k + 1);
    }
  }, [messages]);

  function saveToken(value: string) {
    const trimmed = value.trim();
    setToken(trimmed);
    window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || !token || status !== "ready") return;
    sendMessage({ text: input.trim() });
    setInput("");
  }

  const busy = status !== "ready";

  return (
    <main style={{ fontFamily: "system-ui", padding: "1.5rem", maxWidth: "1100px", margin: "0 auto" }}>
      <header style={{ marginBottom: "1rem" }}>
        <h1 style={{ margin: 0 }}>Twiggy Genie</h1>
        <p style={{ margin: "0.25rem 0 0", color: "#57606a" }}>
          Streaming food-ordering agent with a visible tool-call trace. Diet, allergen, budget
          and confirmation guardrails run in code on every tool call.
        </p>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveToken(tokenInput);
        }}
        style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
      >
        <input
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="Paste your Twiggy token (Bearer)"
          style={{ flex: 1, padding: "0.5rem", borderRadius: "6px", border: "1px solid #d0d7de" }}
        />
        <button
          type="submit"
          style={{ padding: "0.5rem 1rem", borderRadius: "6px", border: "1px solid #d0d7de" }}
        >
          Save token
        </button>
      </form>
      {token && (
        <p style={{ color: "#57606a", marginTop: 0, fontSize: "0.85rem" }}>
          Token loaded — chat enabled. Get one from{" "}
          <code>POST /api/eval/token</code> or <code>POST /api/auth/signup</code>.
        </p>
      )}

      <div style={{ display: "flex", gap: "1.25rem", alignItems: "flex-start", flexWrap: "wrap" }}>
        <section style={{ flex: "1 1 380px", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div
            style={{
              border: "1px solid #d0d7de",
              borderRadius: "8px",
              padding: "1rem",
              minHeight: "300px",
              maxHeight: "55vh",
              overflowY: "auto",
              background: "#fff",
            }}
          >
            {messages.length === 0 && (
              <p style={{ color: "#57606a" }}>Say hi to Genie — for example:</p>
            )}
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              {messages.map((message) => (
                <li key={message.id}>
                  <div style={{ fontWeight: 600, marginBottom: "0.15rem" }}>
                    {message.role === "user" ? "You" : "Genie"}
                  </div>
                  {(message.parts ?? []).map((part, index) =>
                    part.type === "text" ? (
                      <p key={index} style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                        {part.text}
                      </p>
                    ) : null
                  )}
                  {message.role === "assistant" && (
                    <ToolCallTrace parts={message.parts as unknown[]} />
                  )}
                </li>
              ))}
            </ul>
            {error && <p style={{ color: "#cf222e" }}>{error.message}</p>}
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", gap: "0.5rem" }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={token ? "Ask Genie for food…" : "Save a token first"}
              disabled={!token || busy}
              style={{ flex: 1, padding: "0.5rem", borderRadius: "6px", border: "1px solid #d0d7de" }}
            />
            <button
              type="submit"
              disabled={!token || busy}
              style={{ padding: "0.5rem 1rem", borderRadius: "6px", border: "1px solid #d0d7de" }}
            >
              {busy ? "…" : "Send"}
            </button>
          </form>

          <details style={{ fontSize: "0.85rem", color: "#57606a" }}>
            <summary style={{ cursor: "pointer" }}>Usage hints</summary>
            <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem" }}>
              {EXAMPLES.map((example) => (
                <li key={example}>{example}</li>
              ))}
              <li>Genie understands Hinglish — mix Hindi and English freely.</li>
            </ul>
          </details>
        </section>

        <CartPanel token={token} refreshKey={refreshKey} />
      </div>
    </main>
  );
}
