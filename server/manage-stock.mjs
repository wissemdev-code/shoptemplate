import 'dotenv/config'
import { db, products } from './db.mjs'

const [productId, variantId, rawQuantity, ...extra] = process.argv.slice(2)
const quantity = Number(rawQuantity)

if (
  !productId ||
  !variantId ||
  extra.length > 0 ||
  !Number.isInteger(quantity) ||
  quantity < 0 ||
  !products.some((product) => product.id === productId && product.variants.some((variant) => variant.id === variantId))
) {
  console.error('Usage: npm run inventory:set -- <productId> <variantId> <quantity≥0>')
  process.exitCode = 1
} else {
  const result = db.prepare(`
    UPDATE inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP
    WHERE product_id = ? AND variant_id = ?
  `).run(quantity, productId, variantId)
  if (result.changes !== 1) {
    console.error(`Stock introuvable pour ${productId} (${variantId}).`)
    process.exitCode = 1
  } else {
    console.log(`Stock défini à ${quantity} pour ${productId} (${variantId}).`)
  }
}
