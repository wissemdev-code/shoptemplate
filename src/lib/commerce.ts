import type { Product } from './catalog'

export type CartLine = {
  productId: string
  variantId: string
  quantity: number
}

export type CartTotals = {
  subtotalCents: number
  discountCents: number
  discountedSubtotalCents: number
  shippingCents: number | null
  totalCents: number | null
}

export function calculateCartTotals(
  lines: CartLine[],
  catalog: Product[],
  discountPercent = 0,
  shipping?: { flatCents: number; freeFromCents: number },
): CartTotals {
  const subtotalCents = lines.reduce((total, line) => {
    const product = catalog.find((item) => item.id === line.productId)
    if (!product || !Number.isInteger(line.quantity) || line.quantity < 1) return total
    return total + product.priceCents * line.quantity
  }, 0)
  const safeDiscountPercent =
    Number.isInteger(discountPercent) && discountPercent > 0 && discountPercent <= 50
      ? discountPercent
      : 0
  const discountCents = Math.floor((subtotalCents * safeDiscountPercent) / 100)
  const discountedSubtotalCents = subtotalCents - discountCents
  const shippingCents = shipping
    ? discountedSubtotalCents >= shipping.freeFromCents
      ? 0
      : shipping.flatCents
    : null

  return {
    subtotalCents,
    discountCents,
    discountedSubtotalCents,
    shippingCents,
    totalCents: shippingCents === null ? null : discountedSubtotalCents + shippingCents,
  }
}

export function getVariantLabel(product: Product, variantId: string) {
  return product.variants.find((variant) => variant.id === variantId)?.label ?? 'Format à confirmer'
}
