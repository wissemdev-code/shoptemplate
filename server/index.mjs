import 'dotenv/config'
import express from 'express'
import Stripe from 'stripe'
import { z } from 'zod'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { db, products } from './db.mjs'
import { getDiscountedLineItems } from './pricing.mjs'

const app = express()
const port = Number(process.env.PORT ?? 3001)
const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim()
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()

const checkoutSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(120),
  items: z.array(z.object({
    productId: z.string().min(1),
    variantId: z.string().min(1),
    quantity: z.number().int().min(1).max(99),
  }).strict()).min(1).max(20),
  promoCode: z.string().trim().max(40).optional(),
}).strict().superRefine((value, context) => {
  const seen = new Set()
  value.items.forEach((item, index) => {
    const key = `${item.productId}:${item.variantId}`
    if (seen.has(key)) {
      context.addIssue({ code: 'custom', path: ['items', index], message: 'Les lignes de panier en double ne sont pas autorisées.' })
    }
    seen.add(key)
  })
})

const promoSchema = z.object({ code: z.string().trim().min(1).max(40) }).strict()

function sendError(response, status, error, message) {
  return response.status(status).json({ error, message })
}

function integerSetting(name, minimum = 0) {
  const raw = process.env[name]?.trim()
  if (!raw) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value >= minimum ? value : null
}

function getCheckoutConfig() {
  const flatShippingCents = integerSetting('SHIPPING_FLAT_CENTS', 1)
  const freeShippingFromCents = integerSetting('SHIPPING_FREE_FROM_CENTS', 1)
  const allowedCountries = (process.env.SHIPPING_COUNTRIES ?? '')
    .split(',')
    .map((country) => country.trim().toUpperCase())
    .filter((country) => /^[A-Z]{2}$/.test(country))
  const rawSiteUrl = process.env.PUBLIC_SITE_URL?.trim()
  let siteUrl = null
  try {
    const parsedUrl = new URL(rawSiteUrl)
    if (parsedUrl.protocol === 'https:' || parsedUrl.hostname === 'localhost') siteUrl = parsedUrl.origin
  } catch {
    siteUrl = null
  }

  if (
    !stripeSecretKey?.startsWith('sk_') ||
    !webhookSecret?.startsWith('whsec_') ||
    process.env.STRIPE_AUTOMATIC_TAX?.trim().toLowerCase() !== 'true' ||
    process.env.STORE_READY?.trim().toLowerCase() !== 'true' ||
    flatShippingCents === null ||
    freeShippingFromCents === null ||
    allowedCountries.length === 0 ||
    !siteUrl
  ) {
    return null
  }

  return { flatShippingCents, freeShippingFromCents, allowedCountries, siteUrl }
}

function getStripeClient() {
  if (!stripeSecretKey?.startsWith('sk_')) return null
  return new Stripe(stripeSecretKey)
}

function getPromotion(code) {
  const configuredCode = process.env.PROMO_CODE?.trim()
  const percent = integerSetting('PROMO_PERCENT', 1)
  if (!configuredCode || percent === null || percent > 50) return null
  if (code.trim().toUpperCase() !== configuredCode.toUpperCase()) return null
  return { code: configuredCode.toUpperCase(), percent }
}

function reserveInventory(items, orderId, details) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const findStock = db.prepare('SELECT quantity FROM inventory WHERE product_id = ? AND variant_id = ?')
    const decreaseStock = db.prepare(`
      UPDATE inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
      WHERE product_id = ? AND variant_id = ? AND quantity >= ?
    `)
    const insertOrder = db.prepare(`
      INSERT INTO orders (
        id, email, customer_name, currency, subtotal_cents, discount_cents,
        shipping_cents, total_cents, status
      ) VALUES (?, ?, ?, 'eur', ?, ?, ?, ?, 'pending')
    `)
    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, variant_id, product_name, quantity, unit_price_cents)
      VALUES (?, ?, ?, ?, ?, ?)
    `)

    for (const item of items) {
      const stock = findStock.get(item.productId, item.variantId)
      if (!stock || stock.quantity === null || stock.quantity < item.quantity) {
        throw new Error('STOCK_UNAVAILABLE')
      }
    }

    insertOrder.run(
      orderId,
      details.email,
      details.name,
      details.subtotalCents,
      details.discountCents,
      details.shippingCents,
      details.totalCents,
    )
    for (const item of items) {
      decreaseStock.run(item.quantity, item.productId, item.variantId, item.quantity)
      const product = products.find((entry) => entry.id === item.productId)
      const variant = product.variants.find((entry) => entry.id === item.variantId)
      insertItem.run(orderId, product.id, variant.id, `${product.name} — ${variant.label}`, item.quantity, product.priceCents)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function restoreInventoryAndMark(orderId, status) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId)
    if (!order) throw new Error(`Order ${orderId} was not found.`)
    if (order.status === 'pending') {
      const items = db.prepare('SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?').all(orderId)
      const restore = db.prepare(`
        UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP
        WHERE product_id = ? AND variant_id = ? AND quantity IS NOT NULL
      `)
      for (const item of items) restore.run(item.quantity, item.product_id, item.variant_id)
      db.prepare('UPDATE orders SET status = ? WHERE id = ? AND status = ?').run(status, orderId, 'pending')
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function markPaid(session) {
  const orderId = session.metadata?.orderId
  if (!orderId) throw new Error('Stripe session is missing its order reference.')
  const order = db.prepare('SELECT id, status FROM orders WHERE id = ? AND stripe_session_id = ?').get(orderId, session.id)
  if (!order) throw new Error(`No order matches Stripe session ${session.id}.`)
  if (order.status === 'paid') return
  if (order.status !== 'pending') throw new Error(`Order ${orderId} cannot transition from ${order.status} to paid.`)
  const address = session.shipping_details?.address
  const updated = db.prepare(`
    UPDATE orders SET
      status = 'paid',
      shipping_name = ?,
      shipping_line1 = ?,
      shipping_line2 = ?,
      shipping_city = ?,
      shipping_postal_code = ?,
      shipping_country = ?
    WHERE id = ? AND status = 'pending'
  `).run(
    session.shipping_details?.name ?? null,
    address?.line1 ?? null,
    address?.line2 ?? null,
    address?.city ?? null,
    address?.postal_code ?? null,
    address?.country ?? null,
    orderId,
  )
  if (updated.changes !== 1) throw new Error(`Order ${orderId} changed while payment was being recorded.`)
}

function handleStripeEvent(event) {
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object
    if (session.payment_status === 'paid') markPaid(session)
  } else if (event.type === 'checkout.session.expired') {
    const session = event.data.object
    const order = db.prepare('SELECT id FROM orders WHERE stripe_session_id = ?').get(session.id)
    if (order) restoreInventoryAndMark(order.id, 'expired')
  }
}

app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (request, response) => {
  const stripe = getStripeClient()
  const signature = request.header('stripe-signature')
  if (!stripe || !webhookSecret) {
    return sendError(response, 503, 'PAYMENT_NOT_CONFIGURED', 'Le paiement sécurisé n’est pas encore configuré.')
  }
  if (!signature) return sendError(response, 400, 'MISSING_SIGNATURE', 'Signature Stripe manquante.')
  let event
  try {
    event = stripe.webhooks.constructEvent(request.body, signature, webhookSecret)
  } catch (error) {
    console.error('Signature webhook Stripe invalide.', error)
    return sendError(response, 400, 'INVALID_SIGNATURE', 'Signature de paiement invalide.')
  }
  try {
    handleStripeEvent(event)
  } catch (error) {
    console.error('Impossible de traiter l’événement Stripe.', error)
    return sendError(response, 500, 'WEBHOOK_PROCESSING_FAILED', 'Événement de paiement non traité.')
  }
  return response.json({ received: true })
})

app.use(express.json({ limit: '16kb' }))

app.get('/api/health', (_request, response) => response.json({ status: 'ok' }))

app.get('/api/checkout/status', (_request, response) => {
  response.json({ enabled: Boolean(getCheckoutConfig() && getStripeClient()) })
})

app.get('/api/inventory', (_request, response) => {
  try {
    const inventory = db.prepare(`
      SELECT product_id AS productId, variant_id AS variantId, quantity
      FROM inventory ORDER BY product_id, variant_id
    `).all()
    return response.json({ inventory })
  } catch (error) {
    console.error('Impossible de lire les stocks.', error)
    return sendError(response, 500, 'INVENTORY_READ_FAILED', 'Le stock ne peut pas être consulté pour le moment.')
  }
})

app.post('/api/promotions/validate', (request, response) => {
  const parsed = promoSchema.safeParse(request.body)
  if (!parsed.success) return sendError(response, 400, 'INVALID_PROMOTION', 'Saisissez un code valide.')
  if (!process.env.PROMO_CODE || !process.env.PROMO_PERCENT) {
    return sendError(response, 503, 'PROMOTIONS_NOT_CONFIGURED', 'Aucun code promotionnel n’est actif.')
  }
  const promotion = getPromotion(parsed.data.code)
  if (!promotion) return sendError(response, 404, 'PROMOTION_NOT_FOUND', 'Ce code n’est pas valide ou n’est plus actif.')
  return response.json(promotion)
})

app.post('/api/checkout', async (request, response) => {
  const config = getCheckoutConfig()
  const stripe = getStripeClient()
  if (!config || !stripe) {
    return sendError(response, 503, 'CHECKOUT_NOT_CONFIGURED', 'Le paiement est désactivé : validez les produits, le cadre commercial, Stripe, les stocks, la livraison et les pays de destination avant ouverture.')
  }

  const parsed = checkoutSchema.safeParse(request.body)
  if (!parsed.success) return sendError(response, 400, 'INVALID_CHECKOUT', 'Vérifiez les coordonnées et le contenu du panier.')
  const input = parsed.data

  const resolvedItems = input.items.map((item) => {
    const product = products.find((entry) => entry.id === item.productId)
    const variant = product?.variants.find((entry) => entry.id === item.variantId)
    return product && variant ? { ...item, product, variant } : null
  })
  if (resolvedItems.some((item) => item === null)) {
    return sendError(response, 400, 'PRODUCT_NOT_FOUND', 'Un article ou une variante de votre panier n’est plus disponible.')
  }

  const subtotalCents = resolvedItems.reduce((sum, item) => sum + item.product.priceCents * item.quantity, 0)
  let discountCents = 0
  let promotion = null
  if (input.promoCode) {
    promotion = getPromotion(input.promoCode)
    if (!promotion) return sendError(response, 400, 'PROMOTION_NOT_VALID', 'Le code promotionnel n’est pas actif.')
    discountCents = Math.floor((subtotalCents * promotion.percent) / 100)
  }
  const discountedSubtotal = subtotalCents - discountCents
  const shippingCents = discountedSubtotal >= config.freeShippingFromCents ? 0 : config.flatShippingCents
  const totalCents = discountedSubtotal + shippingCents
  const orderId = randomUUID()

  try {
    reserveInventory(input.items, orderId, {
      email: input.email,
      name: input.name,
      subtotalCents,
      discountCents,
      shippingCents,
      totalCents,
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'STOCK_UNAVAILABLE') {
      return sendError(response, 409, 'STOCK_UNAVAILABLE', 'Le stock n’est pas confirmé pour un ou plusieurs articles.')
    }
    console.error('Impossible de réserver le stock et de créer la commande.', error)
    return sendError(response, 500, 'ORDER_CREATION_FAILED', 'La commande n’a pas pu être préparée.')
  }

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: input.email,
      line_items: getDiscountedLineItems(
        resolvedItems,
        promotion?.percent ?? 0,
        discountCents,
        subtotalCents,
      ),
      automatic_tax: { enabled: true },
      ...(shippingCents > 0 ? {
        shipping_options: [{
          shipping_rate_data: {
            type: 'fixed_amount',
            fixed_amount: { amount: shippingCents, currency: 'eur' },
            display_name: 'Livraison',
            tax_behavior: 'inclusive',
          },
        }],
      } : {}),
      shipping_address_collection: { allowed_countries: config.allowedCountries },
      metadata: { orderId, promoCode: promotion?.code ?? '' },
      payment_intent_data: { metadata: { orderId } },
      success_url: `${config.siteUrl}/commande/confirmation?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${config.siteUrl}/panier?paiement=annule`,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    })
    db.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ?').run(session.id, orderId)
    return response.status(201).json({ url: session.url })
  } catch (error) {
    try {
      restoreInventoryAndMark(orderId, 'failed')
    } catch (rollbackError) {
      console.error('Impossible de libérer le stock après une erreur Stripe.', rollbackError)
    }
    console.error('Stripe n’a pas pu créer la session de paiement.', error)
    return sendError(response, 502, 'PAYMENT_PROVIDER_ERROR', 'La session de paiement n’a pas pu être créée. Aucune transaction n’a été confirmée.')
  }
})

app.get('/api/checkout/verify', async (request, response) => {
  const sessionId = typeof request.query.session_id === 'string' ? request.query.session_id : ''
  if (!sessionId || sessionId.length > 255) {
    return sendError(response, 400, 'INVALID_SESSION', 'Identifiant de paiement manquant ou invalide.')
  }
  const stripe = getStripeClient()
  if (!stripe) return sendError(response, 503, 'PAYMENT_NOT_CONFIGURED', 'La vérification du paiement n’est pas configurée.')
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    if (!session.metadata?.orderId) return sendError(response, 404, 'ORDER_NOT_FOUND', 'La commande associée est introuvable.')
    const order = db.prepare('SELECT id FROM orders WHERE id = ? AND stripe_session_id = ?').get(session.metadata.orderId, session.id)
    if (!order) return sendError(response, 404, 'ORDER_NOT_FOUND', 'La commande associée est introuvable.')
    if (session.payment_status === 'paid') markPaid(session)
    return response.json({ paymentStatus: session.payment_status === 'paid' ? 'paid' : 'unpaid' })
  } catch (error) {
    console.error('Impossible de vérifier le statut de la session Stripe.', error)
    return sendError(response, 502, 'PAYMENT_VERIFICATION_FAILED', 'Le statut du paiement n’a pas pu être vérifié.')
  }
})

app.use('/api', (_request, response) => sendError(response, 404, 'API_ROUTE_NOT_FOUND', 'Cette route API n’existe pas.'))

const distributionPath = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
if (existsSync(distributionPath)) {
  app.use(express.static(distributionPath, { maxAge: '1h' }))
  app.get(/.*/, (_request, response) => response.sendFile(resolve(distributionPath, 'index.html')))
}

app.listen(port, () => {
  console.log(`Myrte & Mousse server listening on http://localhost:${port}`)
})
