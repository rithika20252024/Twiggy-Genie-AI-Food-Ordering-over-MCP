import {
  GuardrailError,
  NotFoundError,
  EmptyCartError,
  CancelNotAllowedError,
} from "@twiggy/services";

export interface ToolError {
  error: string;
  message: string;
  meta?: unknown;
}

/**
 * Maps a thrown service-layer error into the chat-side tool-result payload
 * `{ error, message, meta }`, identical in shape to the MCP `toMcpResult`
 * mapping so the model reads the same structured errors on both paths.
 *
 * Guardrail violations carry their guardrail code; known resource/state errors
 * use their error class name; everything else becomes INTERNAL_ERROR.
 */
export function toToolError(err: unknown): ToolError {
  if (err instanceof GuardrailError) {
    return { error: err.code, message: err.message, meta: err.meta };
  }
  if (
    err instanceof NotFoundError ||
    err instanceof EmptyCartError ||
    err instanceof CancelNotAllowedError
  ) {
    return { error: err.name, message: err.message };
  }
  return {
    error: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : "Unexpected server error",
  };
}
