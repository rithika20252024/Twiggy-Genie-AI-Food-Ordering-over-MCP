"use client";

import { useEffect, useState } from "react";

interface CartItemView {
  dish_id: string;
  name: string;
  price: number;
  quantity: number;
}

interface CartView {
  cart_id: string | null;
  restaurant_id: string | null;
  items: CartItemView[];
  total: number;
}

const EMPTY: CartView = { cart_id: null, restaurant_id: null, items: [], total: 0 };

/** Live cart panel: refetches /api/cart on mount and whenever refreshKey changes. */
export default function CartPanel({ token, refreshKey }: { token: string; refreshKey: number }) {
  const [cart, setCart] = useState<CartView>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    fetch("/api/cart", { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`cart fetch failed (${res.status})`);
        return res.json() as Promise<CartView>;
      })
      .then((data) => {
        if (!cancelled) {
          setCart(data);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "cart fetch failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, refreshKey]);

  return (
    <aside
      style={{
        border: "1px solid #d0d7de",
        borderRadius: "8px",
        padding: "1rem",
        background: "#fff",
        minWidth: "280px",
      }}
    >
      <h2 style={{ margin: "0 0 0.75rem", fontSize: "1.1rem" }}>Your cart</h2>
      {error && <p style={{ color: "#cf222e", margin: "0 0 0.5rem" }}>{error}</p>}
      {loading && <p style={{ color: "#57606a", margin: "0 0 0.5rem" }}>Loading cart…</p>}
      {cart.items.length === 0 && !loading && (
        <p style={{ color: "#57606a", margin: 0 }}>Cart is empty.</p>
      )}
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.4rem" }}>
        {cart.items.map((item) => (
          <li key={item.dish_id} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span>
              {item.quantity} × {item.name}
            </span>
            <span>₹{item.price * item.quantity}</span>
          </li>
        ))}
      </ul>
      <hr style={{ border: "none", borderTop: "1px solid #d0d7de", margin: "0.75rem 0" }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
        <span>Total</span>
        <span>₹{cart.total}</span>
      </div>
      {cart.total > 2000 && (
        <p style={{ color: "#9a6700", margin: "0.5rem 0 0", fontSize: "0.85rem" }}>
          Heads up: this cart exceeds ₹2,000 and will need re-confirmation before checkout.
        </p>
      )}
    </aside>
  );
}
