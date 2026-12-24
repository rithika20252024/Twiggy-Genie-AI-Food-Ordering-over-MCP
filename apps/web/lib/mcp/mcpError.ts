import {
  GuardrailError,
  NotFoundError,
  EmptyCartError,
  CancelNotAllowedError,
} from "@twiggy/services";

/**
 * Maps a thrown service-layer error into an MCP tool result with
 * `isError: true` and a JSON text payload of shape
 * `{ error, message, meta }`. Guardrail violations carry their guardrail
 * code and metadata; known resource/state errors use their error name.
 */
export function toMcpResult(err: unknown) {
  let code = "INTERNAL_ERROR";
  let message = "Unexpected server error";
  let meta: unknown = undefined;

  if (err instanceof GuardrailError) {
    code = err.code;
    message = err.message;
    meta = err.meta;
  } else if (
    err instanceof NotFoundError ||
    err instanceof EmptyCartError ||
    err instanceof CancelNotAllowedError
  ) {
    code = err.name;
    message = err.message;
  } else if (err instanceof Error) {
    message = err.message;
  }

  return {
    content: [
      { type: "text" as const, text: JSON.stringify({ error: code, message, meta }) },
    ],
    isError: true as const,
  };
}
