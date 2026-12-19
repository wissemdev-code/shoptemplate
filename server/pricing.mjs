export function getDiscountedLineItems(items, percent, discountCents, subtotalCents) {
  const units = items.flatMap((item) =>
    Array.from({ length: item.quantity }, () => ({
      productId: item.product.id,
      variantId: item.variant.id,
      productName: item.product.name,
      variantName: item.variant.label,
      originalAmount: item.product.priceCents,
      amount: Math.floor((item.product.priceCents * (100 - percent)) / 100),
    })),
  )
  let remainingCents = subtotalCents - discountCents - units.reduce((sum, unit) => sum + unit.amount, 0)
  for (const unit of units) {
    if (remainingCents === 0) break
    if (unit.amount < unit.originalAmount) {
      unit.amount += 1
      remainingCents -= 1
    }
  }
  if (remainingCents !== 0) throw new Error('Unable to allocate promotion amount to Stripe line items.')

  const grouped = new Map()
  for (const unit of units) {
    const key = `${unit.productId}:${unit.variantId}:${unit.amount}`
    const existing = grouped.get(key)
    if (existing) existing.quantity += 1
    else grouped.set(key, { ...unit, quantity: 1 })
  }
  return [...grouped.values()].map((item) => ({
    quantity: item.quantity,
    price_data: {
      currency: 'eur',
      tax_behavior: 'inclusive',
      unit_amount: item.amount,
      product_data: { name: `${item.productName} — ${item.variantName}` },
    },
  }))
}
