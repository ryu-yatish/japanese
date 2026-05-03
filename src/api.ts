import type { Store } from "./types";

export async function loadStore(): Promise<Store> {
  const res = await fetch("/api/store");
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function saveStore(store: Store): Promise<void> {
  const res = await fetch("/api/store", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(store, null, 2),
  });
  if (!res.ok) throw new Error(await res.text());
}
