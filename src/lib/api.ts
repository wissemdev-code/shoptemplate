export type InventoryRecord = {
  productId: string
  variantId: string
  quantity: number | null
}

export async function fetchCheckoutStatus(signal?: AbortSignal) {
  const response = await fetch('/api/checkout/status', { signal })
  return readResponse<{ enabled: boolean }>(response)
}

async function readResponse<T>(response: Response): Promise<T> {
  const result = (await response.json()) as { error?: string; message?: string } & T
  if (!response.ok) {
    throw new Error(result.message ?? result.error ?? `Erreur de requête (${response.status}).`)
  }
  return result
}

export async function fetchInventory(signal?: AbortSignal) {
  const response = await fetch('/api/inventory', { signal })
  const result = await readResponse<{ inventory: InventoryRecord[] }>(response)
  return result.inventory
}

export async function validatePromotion(code: string) {
  const response = await fetch('/api/promotions/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  return readResponse<{ code: string; percent: number }>(response)
}

export async function createCheckout(payload: {
  email: string
  name: string
  items: { productId: string; variantId: string; quantity: number }[]
  promoCode?: string
}) {
  const response = await fetch('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return readResponse<{ url: string }>(response)
}

export async function verifyCheckout(sessionId: string) {
  const response = await fetch(`/api/checkout/verify?session_id=${encodeURIComponent(sessionId)}`)
  return readResponse<{ paymentStatus: 'paid' | 'unpaid' | 'unknown' }>(response)
}
