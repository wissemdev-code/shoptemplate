import { describe, expect, it } from 'vitest'
import { calculateCartTotals } from '../src/lib/commerce'
import type { Product } from '../src/lib/catalog'
import { getDiscountedLineItems } from '../server/pricing.mjs'

const catalog: Product[] = [
  {
    id: 'plant',
    slug: 'plant',
    name: 'Plant',
    category: 'Care',
    priceCents: 2490,
    description: '',
    features: [],
    variants: [{ id: 'one', label: 'One' }],
    image: '',
    imageAlt: '',
    featured: false,
  },
]

describe('calculateCartTotals', () => {
  it('applies discounts in cents and calculates configured shipping', () => {
    const totals = calculateCartTotals(
      [{ productId: 'plant', variantId: 'one', quantity: 2 }],
      catalog,
      10,
      { flatCents: 490, freeFromCents: 5000 },
    )

    expect(totals).toEqual({
      subtotalCents: 4980,
      discountCents: 498,
      discountedSubtotalCents: 4482,
      shippingCents: 490,
      totalCents: 4972,
    })

  })

  describe('Stripe line item pricing', () => {
    it('allocates rounded discounts without changing the order total', () => {
      const items = [
        { quantity: 2, product: { id: 'a', name: 'A', priceCents: 1290 }, variant: { id: 'one', label: 'One' } },
        { quantity: 1, product: { id: 'b', name: 'B', priceCents: 2490 }, variant: { id: 'one', label: 'One' } },
      ]
      const subtotalCents = 5070
      const discountCents = Math.floor((subtotalCents * 15) / 100)
      const lineItems = getDiscountedLineItems(items, 15, discountCents, subtotalCents)
      const stripeTotal = lineItems.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0)

      expect(stripeTotal).toBe(subtotalCents - discountCents)
      expect(lineItems.every((item) => item.price_data.tax_behavior === 'inclusive')).toBe(true)
    })

    it('preserves full prices when no promotion is applied', () => {
      const items = [
        { quantity: 2, product: { id: 'a', name: 'A', priceCents: 1290 }, variant: { id: 'one', label: 'One' } },
      ]
      const lineItems = getDiscountedLineItems(items, 0, 0, 2580)

      expect(lineItems).toHaveLength(1)
      expect(lineItems[0].price_data.unit_amount * lineItems[0].quantity).toBe(2580)
    })
  })

  it('keeps totals incomplete until shipping rates are configured', () => {
    const totals = calculateCartTotals([{ productId: 'plant', variantId: 'one', quantity: 1 }], catalog)

    expect(totals.shippingCents).toBeNull()
    expect(totals.totalCents).toBeNull()
  })

  it('does not count unknown products or invalid quantities', () => {
    const totals = calculateCartTotals(
      [
        { productId: 'missing', variantId: 'one', quantity: 2 },
        { productId: 'plant', variantId: 'one', quantity: 0 },
      ],
      catalog,
      100,
    )

    expect(totals.subtotalCents).toBe(0)
    expect(totals.discountCents).toBe(0)
  })
})
