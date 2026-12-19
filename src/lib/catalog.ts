import catalogData from '../../shared/products.json'

export type Product = {
  id: string
  slug: string
  name: string
  category: string
  priceCents: number
  description: string
  features: string[]
  variants: { id: string; label: string }[]
  image: string
  imageAlt: string
  featured: boolean
}

export const products: Product[] = catalogData

export function getProductBySlug(slug: string | undefined) {
  return products.find((product) => product.slug === slug)
}

export function getProductById(id: string) {
  return products.find((product) => product.id === id)
}
