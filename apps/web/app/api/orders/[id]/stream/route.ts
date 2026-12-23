import { NextResponse } from "next/server";
import { trackOrder, NotFoundError } from "@twiggy/services";
import { authenticateRequest } from "@/lib/auth";

/**
 * SSE stream of a single order's lifecycle.
 *
 * GET /api/orders/[id]/stream — Bearer-authenticated. Emits
 * `data: {order_id, status, eta_minutes}` frames on connect and whenever the
 * status changes, then an `event: done` frame and stream close once the order
 * reaches DELIVERED or CANCELLED (or the client disconnects / 30 min cap).
 */

const POLL_INTERVAL_MS = 5000;
const MAX_STREAM_MS = 30 * 60 * 1000;

type OrderFrame = {
  order_id: string;
  status: string;
  eta_minutes: number;
};

function frameOf(order: { id: string; status: string; estimatedEta: number }): OrderFrame {
  return { order_id: order.id, status: order.status, eta_minutes: order.estimatedEta };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<Response> {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await ctx.params;

  let initial;
  try {
    initial = await trackOrder(user.id, id);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: "order not found" }, { status: 404 });
    }
    throw err;
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const close = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      };

      const send = (chunk: string) => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        }
      };

      const abort = () => close();
      req.signal.addEventListener("abort", abort);

      const terminal = (status: string) => status === "DELIVERED" || status === "CANCELLED";

      // First frame: current status immediately.
      let lastStatus: string = initial.status;
      send(`data: ${JSON.stringify(frameOf(initial))}\n\n`);

      const startedAt = Date.now();

      if (terminal(initial.status)) {
        send(`event: done\ndata: ${JSON.stringify(frameOf(initial))}\n\n`);
        req.signal.removeEventListener("abort", abort);
        close();
        return;
      }

      while (!closed && Date.now() - startedAt < MAX_STREAM_MS) {
        await sleep(POLL_INTERVAL_MS);
        if (closed || req.signal.aborted) break;

        try {
          const order = await trackOrder(user.id, id);
          if (order.status !== lastStatus) {
            lastStatus = order.status;
            send(`data: ${JSON.stringify(frameOf(order))}\n\n`);
          }
          if (terminal(order.status)) {
            send(`event: done\ndata: ${JSON.stringify(frameOf(order))}\n\n`);
            break;
          }
        } catch {
          // Transient read failure: keep polling until the cap.
        }
      }

      req.signal.removeEventListener("abort", abort);
      close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
