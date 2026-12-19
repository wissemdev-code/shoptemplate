import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Heart,
  Leaf,
  Menu,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Sprout,
  X,
} from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { createCheckout, fetchCheckoutStatus, fetchInventory, validatePromotion, verifyCheckout, type InventoryRecord } from './lib/api'
import { getProductById, getProductBySlug, products } from './lib/catalog'
import { calculateCartTotals, getVariantLabel, type CartLine } from './lib/commerce'
import './App.css'

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const money = (cents: number) => currency.format(cents / 100)
const currentYear = new Date().getFullYear()

type StoredResult<T> = { value: T; error: boolean }
type StoreContextValue = {
  cart: CartLine[]
  favorites: string[]
  inventory: Record<string, number | null>
  inventoryError: boolean
  addToCart: (productId: string, variantId: string, quantity: number) => void
  changeQuantity: (productId: string, variantId: string, quantity: number) => void
  removeFromCart: (productId: string, variantId: string) => void
  toggleFavorite: (productId: string) => void
  discountPercent: number
  promoCode: string
  setPromotion: (code: string, percent: number) => void
  clearPromotion: () => void
  toast: string
  storageWarning: boolean
}

const StoreContext = createContext<StoreContextValue | null>(null)

function readStoredCart(): StoredResult<CartLine[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('myrte-cart-v1') ?? '[]')
    if (!Array.isArray(value)) return { value: [], error: true }
    const validLines = value.filter((line: unknown): line is CartLine => {
        if (
          typeof line !== 'object' ||
          line === null ||
          !('productId' in line) ||
          !('variantId' in line) ||
          !('quantity' in line) ||
          typeof line.productId !== 'string' ||
          typeof line.variantId !== 'string' ||
          typeof line.quantity !== 'number' ||
          !Number.isInteger(line.quantity) ||
          line.quantity < 1 ||
          line.quantity > 99
        ) return false
        return Boolean(getProductById(line.productId)?.variants.some((variant) => variant.id === line.variantId))
      })
    return { value: validLines, error: validLines.length !== value.length }
  } catch (error) {
    console.error('Impossible de lire le panier enregistré.', error)
    return { value: [], error: true }
  }
}

function readStoredFavorites(): StoredResult<string[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('myrte-favorites-v1') ?? '[]')
    if (!Array.isArray(value)) return { value: [], error: true }
    const validIds = value.filter((id: unknown): id is string => typeof id === 'string' && Boolean(getProductById(id)))
    return { value: validIds, error: validIds.length !== value.length }
  } catch (error) {
    console.error('Impossible de lire les favoris enregistrés.', error)
    return { value: [], error: true }
  }
}

function inventoryKey(productId: string, variantId: string) {
  return `${productId}:${variantId}`
}

function AppProvider({ children }: { children: ReactNode }) {
  const [initialCart] = useState(readStoredCart)
  const [initialFavorites] = useState(readStoredFavorites)
  const [cart, setCart] = useState(initialCart.value)
  const [favorites, setFavorites] = useState(initialFavorites.value)
  const [storageWarning, setStorageWarning] = useState(initialCart.error || initialFavorites.error)
  const [inventory, setInventory] = useState<Record<string, number | null>>({})
  const [inventoryError, setInventoryError] = useState(false)
  const [discountPercent, setDiscountPercent] = useState(0)
  const [promoCode, setPromoCode] = useState('')
  const [toast, setToast] = useState('')

  useEffect(() => {
    try {
      localStorage.setItem('myrte-cart-v1', JSON.stringify(cart))
    } catch (error) {
      console.error('Impossible d’enregistrer le panier sur cet appareil.', error)
      queueMicrotask(() => setStorageWarning(true))
    }
  }, [cart])

  useEffect(() => {
    try {
      localStorage.setItem('myrte-favorites-v1', JSON.stringify(favorites))
    } catch (error) {
      console.error('Impossible d’enregistrer les favoris sur cet appareil.', error)
      queueMicrotask(() => setStorageWarning(true))
    }
  }, [favorites])

  useEffect(() => {
    let active = true
    fetchInventory()
      .then((records: InventoryRecord[]) => {
        if (!active) return
        setInventory(
          Object.fromEntries(records.map((record) => [inventoryKey(record.productId, record.variantId), record.quantity])),
        )
      })
      .catch((error: unknown) => {
        if (!active) return
        console.error('Impossible de charger les stocks.', error)
        setInventoryError(true)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(''), 2800)
    return () => window.clearTimeout(timeout)
  }, [toast])

  const value = useMemo<StoreContextValue>(
    () => ({
      cart,
      favorites,
      inventory,
      inventoryError,
      addToCart: (productId, variantId, quantity) => {
        setCart((current) => {
          const existing = current.find(
            (line) => line.productId === productId && line.variantId === variantId,
          )
          if (!existing) return [...current, { productId, variantId, quantity: Math.min(99, quantity) }]
          return current.map((line) =>
            line.productId === productId && line.variantId === variantId
              ? { ...line, quantity: Math.min(99, line.quantity + quantity) }
              : line,
          )
        })
        setToast('Ajouté au panier de prévisualisation.')
      },
      changeQuantity: (productId, variantId, quantity) => {
        if (quantity < 1) {
          setCart((current) =>
            current.filter((line) => line.productId !== productId || line.variantId !== variantId),
          )
          return
        }
        setCart((current) =>
          current.map((line) =>
            line.productId === productId && line.variantId === variantId
              ? { ...line, quantity: Math.min(99, quantity) }
              : line,
          ),
        )
      },
      removeFromCart: (productId, variantId) =>
        setCart((current) =>
          current.filter((line) => line.productId !== productId || line.variantId !== variantId),
        ),
      toggleFavorite: (productId) =>
        setFavorites((current) =>
          current.includes(productId)
            ? current.filter((id) => id !== productId)
            : [...current, productId],
        ),
      discountPercent,
      promoCode,
      setPromotion: (code, percent) => {
        setPromoCode(code)
        setDiscountPercent(percent)
      },
      clearPromotion: () => {
        setPromoCode('')
        setDiscountPercent(0)
      },
      toast,
      storageWarning,
    }),
    [cart, favorites, inventory, inventoryError, discountPercent, promoCode, toast, storageWarning],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('Le contexte de boutique doit être utilisé dans AppProvider.')
  return value
}

function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <StoreShell />
      </AppProvider>
    </BrowserRouter>
  )
}

function StoreShell() {
  const { cart, toast, storageWarning, inventoryError } = useStore()
  const cartCount = cart.reduce((total, item) => total + item.quantity, 0)
  const location = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname])

  useEffect(() => {
    const product = products.find((entry) => location.pathname === `/produit/${entry.slug}`)
    const pageTitle = product
      ? `${product.name} — Myrte & Mousse`
      : location.pathname === '/'
        ? 'Myrte & Mousse — Grandir, à son rythme.'
        : `${({
            '/boutique': 'La boutique',
            '/panier': 'Panier',
            '/commande': 'Commande',
            '/commande/confirmation': 'Confirmation de paiement',
            '/a-propos': 'Notre démarche',
            '/contact': 'Contact',
            '/faq': 'Questions fréquentes',
            '/livraison': 'Livraison',
            '/retours': 'Retours et remboursements',
            '/mentions-legales': 'Mentions légales',
            '/conditions-generales': 'Conditions générales de vente',
            '/confidentialite': 'Confidentialité',
          } as Record<string, string>)[location.pathname] ?? 'Page introuvable'} — Myrte & Mousse`
    document.title = pageTitle
    document.querySelector('meta[name="description"]')?.setAttribute(
      'content',
      product?.description ?? 'Myrte & Mousse — accessoires choisis pour le bouturage, le rempotage et l’entretien des plantes d’intérieur.',
    )
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', pageTitle)
    document.querySelector('meta[property="og:description"]')?.setAttribute(
      'content',
      product?.description ?? 'Une sélection en préparation autour du bouturage, du rempotage et du soin des plantes d’intérieur.',
    )
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', window.location.href)
    let structuredData = document.querySelector<HTMLScriptElement>('#website-structured-data')
    if (!structuredData) {
      structuredData = document.createElement('script')
      structuredData.id = 'website-structured-data'
      structuredData.type = 'application/ld+json'
      document.head.append(structuredData)
    }
    structuredData.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Myrte & Mousse',
      url: window.location.origin,
      inLanguage: 'fr-FR',
    })
  }, [location.pathname])

  return (
    <>
      <div className="announcement">
        <span>Une boutique en préparation, pensée pour les plantes d’intérieur.</span>
        <Link to="/a-propos">Découvrir notre démarche <ArrowRight size={13} /></Link>
      </div>
      <Header cartCount={cartCount} />
      {storageWarning && (
        <div className="system-notice" role="status">
          Le stockage local est indisponible ou contient des données illisibles. Le panier peut ne pas être conservé.
        </div>
      )}
      {inventoryError && (
        <div className="system-notice" role="status">
          Le stock n’est pas accessible pour le moment. Aucune disponibilité n’est garantie.
        </div>
      )}
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/boutique" element={<ShopPage />} />
          <Route path="/produit/:slug" element={<ProductPage />} />
          <Route path="/panier" element={<CartPage />} />
          <Route path="/commande" element={<CheckoutPage />} />
          <Route path="/commande/confirmation" element={<ConfirmationPage />} />
          <Route path="/a-propos" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/livraison" element={<ShippingPage />} />
          <Route path="/retours" element={<ReturnsPage />} />
          <Route path="/mentions-legales" element={<LegalPage />} />
          <Route path="/conditions-generales" element={<TermsPage />} />
          <Route path="/confidentialite" element={<PrivacyPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <Footer />
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

function Header({ cartCount }: { cartCount: number }) {
  const [search, setSearch] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = search.trim()
    navigate(term ? `/boutique?search=${encodeURIComponent(term)}` : '/boutique')
    setMenuOpen(false)
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <button
          type="button"
          className="mobile-menu icon-button"
          aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <Link to="/" className="brand-lockup" aria-label="Myrte & Mousse, accueil">
          <span className="brand-mark"><Sprout size={24} strokeWidth={1.5} /></span>
          <span className="brand-wordmark">myrte <i>&</i> mousse</span>
        </Link>
        <nav className={`main-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Navigation principale">
          <Link to="/boutique" onClick={() => setMenuOpen(false)}>La boutique</Link>
          <Link to="/a-propos" onClick={() => setMenuOpen(false)}>Notre démarche</Link>
          <Link to="/faq" onClick={() => setMenuOpen(false)}>FAQ</Link>
        </nav>
        <form className="header-search" role="search" onSubmit={submitSearch}>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Rechercher un produit"
            placeholder="Rechercher"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </form>
        <div className="header-actions">
          <Link to="/boutique?favoris=1" className="header-favorites" aria-label="Voir les favoris">
            <Heart size={20} strokeWidth={1.5} />
          </Link>
          <Link to="/panier" className="cart-link" aria-label={`Panier, ${cartCount} article${cartCount > 1 ? 's' : ''}`}>
            <ShoppingBag size={20} strokeWidth={1.5} />
            <span>Panier</span>
            <span className="cart-count" aria-label={`${cartCount} article${cartCount > 1 ? 's' : ''}`}>{cartCount}</span>
          </Link>
        </div>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand">
          <Link to="/" className="brand-lockup">
            <span className="brand-mark"><Sprout size={23} strokeWidth={1.5} /></span>
            <span className="brand-wordmark">myrte <i>&</i> mousse</span>
          </Link>
          <p>Grandir, à son rythme.</p>
          <p className="footer-caption">Une idée de boutique autour du soin des plantes d’intérieur. Le catalogue est encore en validation.</p>
        </div>
        <div className="footer-column">
          <h2>Explorer</h2>
          <Link to="/boutique">La boutique</Link>
          <Link to="/a-propos">Notre démarche</Link>
          <Link to="/faq">Questions fréquentes</Link>
        </div>
        <div className="footer-column">
          <h2>Informations</h2>
          <Link to="/livraison">Livraison</Link>
          <Link to="/retours">Retours</Link>
          <Link to="/contact">Contact</Link>
        </div>
        <div className="footer-column">
          <h2>Cadre légal</h2>
          <Link to="/mentions-legales">Mentions légales</Link>
          <Link to="/conditions-generales">Conditions de vente</Link>
          <Link to="/confidentialite">Confidentialité</Link>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {currentYear} Myrte & Mousse — projet en préparation</span>
        <span>Visuels d’ambiance, non représentatifs des articles.</span>
      </div>
    </footer>
  )
}

function ImageNote({ className = '' }: { className?: string }) {
  return <span className={`image-note ${className}`}>Photo d’ambiance · article non représenté</span>
}

function ProductCard({ product, index = 0 }: { product: (typeof products)[number]; index?: number }) {
  const { favorites, toggleFavorite, addToCart } = useStore()
  const saved = favorites.includes(product.id)
  const variant = product.variants[0]

  return (
    <article className="product-card" style={{ animationDelay: `${index * 45}ms` }}>
      <div className="product-card-image-wrap">
        <Link to={`/produit/${product.slug}`} className="product-card-image">
          <img src={product.image} alt={product.imageAlt} loading="lazy" decoding="async" />
          <ImageNote />
        </Link>
        <button
          type="button"
          className={`favorite-button icon-button ${saved ? 'is-saved' : ''}`}
          aria-label={saved ? `Retirer ${product.name} des favoris` : `Ajouter ${product.name} aux favoris`}
          aria-pressed={saved}
          onClick={() => toggleFavorite(product.id)}
        >
          <Heart size={19} fill={saved ? 'currentColor' : 'none'} strokeWidth={1.6} />
        </button>
      </div>
      <div className="product-card-info">
        <span className="eyebrow">{product.category}</span>
        <Link to={`/produit/${product.slug}`} className="product-name">{product.name}</Link>
        <div className="product-card-bottom">
          <span className="price">{money(product.priceCents)}</span>
          <button
            type="button"
            className="quick-add icon-button"
            aria-label={`Ajouter ${product.name} au panier`}
            onClick={() => addToCart(product.id, variant.id, 1)}
          >
            <Plus size={18} />
          </button>
        </div>
        <Availability productId={product.id} variantId={variant.id} />
      </div>
    </article>
  )
}

function Availability({ productId, variantId }: { productId: string; variantId: string }) {
  const { inventory, inventoryError } = useStore()
  const quantity = inventory[inventoryKey(productId, variantId)]
  const label = inventoryError
    ? 'Stock indisponible'
    : quantity === undefined || quantity === null
      ? 'Stock à confirmer'
      : quantity > 0
        ? 'Disponible'
        : 'Épuisé'
  return <span className="availability">{label}</span>
}

function ProductGrid({ items }: { items: typeof products }) {
  return (
    <div className="product-grid">
      {items.map((product, index) => <ProductCard key={product.id} product={product} index={index} />)}
    </div>
  )
}

function HomePage() {
  const featured = products.filter((product) => product.featured).slice(0, 4)

  return (
    <>
      <section className="hero-section">
        <div className="hero-copy">
          <span className="eyebrow"><Leaf size={14} /> LA VIE DES PLANTES, SANS PRÉCIPITATION</span>
          <h1>Un peu de soin.<br /><em>Beaucoup de vie.</em></h1>
          <p>Des accessoires choisis pour accompagner les petits gestes qui font du bien aux plantes d’intérieur.</p>
          <Link to="/boutique" className="button button-dark">Découvrir la sélection <ArrowRight size={16} /></Link>
          <div className="hero-footnote"><span className="small-leaf">✳</span> Grandir, à son rythme.</div>
        </div>
        <div className="hero-image">
          <img src="/images/indoor-jungle.jpg" alt="Plante d'intérieur photographiée dans une pièce lumineuse" fetchPriority="high" />
          <div className="hero-image-caption"><span>LE PETIT RITUEL</span><span>Prendre le temps de voir pousser.</span></div>
          <ImageNote />
        </div>
        <div className="hero-index">01 <span>—</span> 04</div>
      </section>

      <section className="promise-strip" aria-label="Notre approche">
        <div><Sprout size={20} /><span>Une sélection pensée pour le quotidien</span></div>
        <div><Leaf size={19} /><span>Des informations produit à vérifier avant lancement</span></div>
        <div><Heart size={19} /><span>Pas d’avis inventés, pas de fausses urgences</span></div>
      </section>

      <section className="section-block home-products">
        <SectionHeading kicker="L’ESSENTIEL, TOUT SIMPLEMENT" title="Les gestes qui font pousser" text="Une première sélection de pistes produit — présentée ici en aperçu, en attendant la validation des fournisseurs." link="/boutique" linkText="Voir toute la sélection" />
        <ProductGrid items={featured} />
      </section>

      <section className="editorial-section">
        <div className="editorial-image">
          <img src="/images/repotting-ritual.jpg" alt="Moment de rempotage, photo d'ambiance" loading="lazy" />
          <ImageNote />
        </div>
        <div className="editorial-copy">
          <span className="eyebrow">NOTRE FAÇON DE VOIR LES CHOSES</span>
          <h2>Le soin commence<br />par <em>l’attention.</em></h2>
          <p>Choisir un accessoire utile, comprendre ce qu’il fait et savoir d’où il vient : c’est la base d’une relation plus simple avec ses plantes.</p>
          <Link to="/a-propos" className="text-link">Lire notre démarche <ArrowRight size={15} /></Link>
        </div>
      </section>

      <section className="newsletter-section">
        <div className="newsletter-icon"><Leaf size={25} strokeWidth={1.4} /></div>
        <span className="eyebrow">UNE NOTE DE TEMPS EN TEMPS</span>
        <h2>Des nouvelles quand<br /><em>tout sera prêt.</em></h2>
        <p>La newsletter n’est pas encore activée. Aucune adresse n’est collectée ni enregistrée.</p>
        <Link to="/contact" className="text-link">Nous écrire <ArrowRight size={15} /></Link>
      </section>
    </>
  )
}

function SectionHeading({ kicker, title, text, link, linkText }: { kicker: string; title: string; text?: string; link?: string; linkText?: string }) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{kicker}</span>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
      </div>
      {link && <Link to={link} className="text-link">{linkText} <ArrowRight size={15} /></Link>}
    </div>
  )
}

function ShopPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [category, setCategory] = useState('Tout')
  const [sort, setSort] = useState('selection')
  const { favorites } = useStore()
  const search = searchParams.get('search')?.toLocaleLowerCase('fr') ?? ''
  const favoritesOnly = searchParams.get('favoris') === '1'
  const categories = ['Tout', ...new Set(products.map((product) => product.category))]
  const filtered = products
    .filter((product) => !favoritesOnly || favorites.includes(product.id))
    .filter((product) => category === 'Tout' || product.category === category)
    .filter((product) => !search || `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase('fr').includes(search))
    .sort((a, b) => sort === 'price-low' ? a.priceCents - b.priceCents : sort === 'price-high' ? b.priceCents - a.priceCents : 0)

  return (
    <div className="page-wrap shop-page">
      <div className="page-heading shop-heading">
        <div>
          <span className="eyebrow">LA SÉLECTION MYRTE & MOUSSE</span>
          <h1>{favoritesOnly ? 'Vos favoris' : 'La boutique'}</h1>
          <p>Une sélection en cours de sourcing. Les offres, caractéristiques et prix sont à confirmer avant commercialisation.</p>
        </div>
        {search && (
          <button type="button" className="text-link clear-search" onClick={() => setSearchParams({})}>
            Résultats pour « {search} » <X size={14} />
          </button>
        )}
      </div>
      <div className="shop-tools">
        <div className="category-filters" aria-label="Filtrer par catégorie">
          {categories.map((name) => (
            <button type="button" key={name} className={category === name ? 'filter-chip is-active' : 'filter-chip'} onClick={() => setCategory(name)}>{name}</button>
          ))}
        </div>
        <label className="sort-control">
          <span>Trier</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="selection">Notre sélection</option>
            <option value="price-low">Prix croissant</option>
            <option value="price-high">Prix décroissant</option>
          </select>
          <ChevronDown size={15} />
        </label>
      </div>
      <p className="result-count">{filtered.length} article{filtered.length > 1 ? 's' : ''} en aperçu</p>
      {filtered.length ? <ProductGrid items={filtered} /> : (
        <div className="empty-state"><Heart size={28} /><h2>Aucun résultat pour l’instant</h2><p>Essayez une autre recherche ou explorez toutes les pistes produit.</p><button className="button button-outline" onClick={() => { setSearchParams({}); setCategory('Tout') }}>Voir toute la sélection</button></div>
      )}
    </div>
  )
}

function ProductPage() {
  const { slug } = useParams()
  const product = getProductBySlug(slug)
  const { addToCart, favorites, toggleFavorite } = useStore()
  const [variantSelection, setVariantSelection] = useState<{ slug: string | undefined; id: string }>({
    slug,
    id: product?.variants[0]?.id ?? '',
  })
  const [quantitySelection, setQuantitySelection] = useState<{ slug: string | undefined; quantity: number }>({
    slug,
    quantity: 1,
  })
  const variantId = variantSelection.slug === slug ? variantSelection.id : product?.variants[0]?.id ?? ''
  const quantity = quantitySelection.slug === slug ? quantitySelection.quantity : 1
  const setQuantity = (update: (value: number) => number) => {
    const currentQuantity = quantitySelection.slug === slug ? quantitySelection.quantity : 1
    setQuantitySelection({ slug, quantity: update(currentQuantity) })
  }

  if (!product) return <NotFoundPage />

  const saved = favorites.includes(product.id)
  const similar = products.filter((item) => item.category === product.category && item.id !== product.id).slice(0, 3)
  const gallery = [product.image, '/images/care-in-action.jpg', '/images/repotting-ritual.jpg']

  return (
    <div className="page-wrap product-page">
      <div className="breadcrumbs"><Link to="/">Accueil</Link><span>/</span><Link to="/boutique">Boutique</Link><span>/</span><span>{product.name}</span></div>
      <div className="product-detail">
        <div className="product-gallery">
          <div className="gallery-main">
            <img src={gallery[0]} alt={product.imageAlt} />
            <ImageNote />
          </div>
          <div className="gallery-thumbs">
            {gallery.slice(1).map((src, index) => (
              <div key={src} className="gallery-thumb">
                <img src={src} alt={`Visuel d’ambiance ${index + 2}, ne représentant pas l’article`} loading="lazy" />
                <ImageNote />
              </div>
            ))}
          </div>
          <p className="image-disclaimer">Ces photographies illustrent l’univers végétal et ne représentent pas le produit exact. Les photos fournisseur autorisées restent à obtenir.</p>
        </div>
        <div className="product-detail-copy">
          <span className="eyebrow">{product.category} · RÉFÉRENCE EN VALIDATION</span>
          <h1>{product.name}</h1>
          <div className="detail-price">{money(product.priceCents)}</div>
          <p className="price-disclaimer">Prix indicatif proposé — à valider avant commercialisation.</p>
          <p className="detail-description">{product.description}</p>
          <div className="details-rule" />
          {product.variants.length > 1 && (
            <label className="field-label variant-field">Style
              <select value={variantId} onChange={(event) => setVariantSelection({ slug, id: event.target.value })}>
                {product.variants.map((variant) => <option value={variant.id} key={variant.id}>{variant.label}</option>)}
              </select>
            </label>
          )}
          <div className="detail-features">
            {product.features.map((feature) => <div key={feature}><Check size={16} />{feature}</div>)}
          </div>
          <div className="detail-stock"><span className="stock-dot" /> <Availability productId={product.id} variantId={variantId} /> · Délai de livraison à confirmer.</div>
          <div className="purchase-row">
            <div className="quantity-control" aria-label="Quantité">
              <button type="button" aria-label="Diminuer la quantité" onClick={() => setQuantity((value) => Math.max(1, value - 1))}><Minus size={14} /></button>
              <span>{quantity}</span>
              <button type="button" aria-label="Augmenter la quantité" onClick={() => setQuantity((value) => Math.min(99, value + 1))}><Plus size={14} /></button>
            </div>
            <button type="button" className="button button-dark add-to-cart" onClick={() => addToCart(product.id, variantId, quantity)}>
              Ajouter au panier de prévisualisation <ShoppingBag size={16} />
            </button>
            <button type="button" className={`icon-button detail-favorite ${saved ? 'is-saved' : ''}`} aria-label={saved ? 'Retirer des favoris' : 'Ajouter aux favoris'} aria-pressed={saved} onClick={() => toggleFavorite(product.id)}>
              <Heart size={19} fill={saved ? 'currentColor' : 'none'} />
            </button>
          </div>
          <p className="checkout-disclaimer">Aucun achat ni paiement n’est possible tant que les produits, le stock, la livraison et les informations légales ne sont pas validés.</p>
          <div className="verified-reviews"><span aria-hidden="true">—</span><p>Aucun avis client vérifié pour le moment.</p></div>
          <details className="detail-accordion"><summary>Livraison et disponibilité <ChevronDown size={16} /></summary><p>Le pays desservi, les délais et le prix de livraison ne sont pas encore définis. <Link to="/livraison">En savoir plus</Link></p></details>
          <details className="detail-accordion"><summary>Retours et garanties <ChevronDown size={16} /></summary><p>Les conditions définitives seront publiées après validation de l’activité et des modalités applicables. <Link to="/retours">Voir les informations disponibles</Link></p></details>
        </div>
      </div>
      {similar.length > 0 && <section className="section-block related-products"><SectionHeading kicker="À DÉCOUVRIR AUSSI" title="Dans le même esprit" /><ProductGrid items={similar} /></section>}
    </div>
  )
}

function CartPage() {
  const { cart, changeQuantity, removeFromCart, discountPercent, promoCode, setPromotion, clearPromotion } = useStore()
  const [searchParams] = useSearchParams()
  const [code, setCode] = useState('')
  const [promoMessage, setPromoMessage] = useState('')
  const [promoError, setPromoError] = useState(false)
  const [promoLoading, setPromoLoading] = useState(false)
  const totals = calculateCartTotals(cart, products, discountPercent)

  async function applyPromo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPromoLoading(true)
    setPromoMessage('')
    setPromoError(false)
    try {
      const result = await validatePromotion(code.trim())
      setPromotion(result.code, result.percent)
      setPromoMessage(`Code ${result.code} appliqué.`)
    } catch (error) {
      setPromoError(true)
      setPromoMessage(error instanceof Error ? error.message : 'Le code promotionnel n’a pas pu être vérifié.')
    } finally {
      setPromoLoading(false)
    }
  }

  if (cart.length === 0) {
    return <div className="page-wrap empty-cart"><div className="empty-state"><ShoppingBag size={30} /><span className="eyebrow">VOTRE SÉLECTION</span><h1>Votre panier est encore vide.</h1><p>Parcourez la sélection en préparation et ajoutez des articles pour les retrouver ici.</p><Link to="/boutique" className="button button-dark">Explorer la boutique <ArrowRight size={16} /></Link></div></div>
  }

  return (
    <div className="page-wrap cart-page">
      {searchParams.get('paiement') === 'annule' && <p className="cancelled-notice" role="status">Le paiement a été annulé. Aucun paiement n’a été confirmé et votre panier est conservé.</p>}
      <div className="page-heading"><span className="eyebrow">VOTRE SÉLECTION</span><h1>Le panier</h1><p>Panier de prévisualisation : les produits, leur stock et les prix finaux restent à confirmer.</p></div>
      <div className="cart-layout">
        <div className="cart-lines">
          {cart.map((line) => {
            const product = getProductById(line.productId)
            if (!product) return null
            return (
              <article className="cart-line" key={`${line.productId}:${line.variantId}`}>
                <Link to={`/produit/${product.slug}`} className="cart-line-image"><img src={product.image} alt={product.imageAlt} /><ImageNote /></Link>
                <div className="cart-line-content">
                  <span className="eyebrow">{product.category}</span>
                  <Link to={`/produit/${product.slug}`} className="cart-line-name">{product.name}</Link>
                  <span className="variant-name">{getVariantLabel(product, line.variantId)}</span>
                  <Availability productId={product.id} variantId={line.variantId} />
                  <div className="cart-line-bottom">
                    <div className="quantity-control"><button type="button" aria-label="Diminuer la quantité" onClick={() => changeQuantity(product.id, line.variantId, line.quantity - 1)}><Minus size={13} /></button><span>{line.quantity}</span><button type="button" aria-label="Augmenter la quantité" onClick={() => changeQuantity(product.id, line.variantId, line.quantity + 1)}><Plus size={13} /></button></div>
                    <span className="price">{money(product.priceCents * line.quantity)}</span>
                  </div>
                </div>
                <button type="button" className="remove-line" onClick={() => removeFromCart(product.id, line.variantId)}>Supprimer</button>
              </article>
            )
          })}
          <Link to="/boutique" className="text-link back-to-shop"><ArrowLeft size={15} /> Continuer la sélection</Link>
        </div>
        <aside className="order-summary">
          <h2>Récapitulatif</h2>
          <div className="summary-row"><span>Sous-total indicatif</span><strong>{money(totals.subtotalCents)}</strong></div>
          {discountPercent > 0 && <div className="summary-row discount-row"><span>Code {promoCode} (−{discountPercent} %)</span><strong>−{money(totals.discountCents)}</strong></div>}
          <div className="summary-row"><span>Livraison</span><strong>À confirmer</strong></div>
          <div className="summary-total"><span>Total définitif</span><strong>À confirmer</strong></div>
          <p className="summary-note">Les prix affichés sont des propositions de travail. Aucun paiement ne sera demandé en prévisualisation.</p>
          <form className="promo-form" onSubmit={applyPromo}>
            <label htmlFor="promo-code">Code promotionnel</label>
            <div><input id="promo-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Votre code" /><button type="submit" disabled={promoLoading || !code.trim()} aria-label="Vérifier le code"><ArrowRight size={16} /></button></div>
            {promoMessage && <p className={promoError ? 'form-message is-error' : 'form-message'} role="status">{promoMessage}</p>}
            {discountPercent > 0 && <button type="button" className="remove-promo" onClick={() => { clearPromotion(); setPromoMessage('Code retiré.') }}>Retirer le code {promoCode}</button>}
          </form>
          <Link to="/commande" className="button button-dark checkout-button">Continuer vers le paiement <ArrowRight size={16} /></Link>
          <div className="secure-note"><span className="small-leaf">✳</span> Paiement désactivé jusqu’à la configuration de Stripe.</div>
        </aside>
      </div>
    </div>
  )
}

function CheckoutPage() {
  const { cart, promoCode } = useStore()
  const [errorMessage, setErrorMessage] = useState('')
  const [readinessError, setReadinessError] = useState('')
  const [checkoutEnabled, setCheckoutEnabled] = useState<boolean | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState({ name: '', email: '' })

  useEffect(() => {
    let active = true
    fetchCheckoutStatus()
      .then(({ enabled }) => { if (active) setCheckoutEnabled(enabled) })
      .catch((error: unknown) => {
        if (!active) return
        console.error('Impossible de vérifier la disponibilité du paiement.', error)
        setReadinessError(error instanceof Error ? error.message : 'Le statut du paiement est indisponible.')
      })
    return () => { active = false }
  }, [])

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setSubmitting(true)
    try {
      const result = await createCheckout({
        name: form.name,
        email: form.email,
        items: cart,
        promoCode: promoCode || undefined,
      })
      if (!result.url.startsWith('https://checkout.stripe.com/')) {
        throw new Error('Le prestataire de paiement a renvoyé une adresse non reconnue. Aucune redirection effectuée.')
      }
      window.location.assign(result.url)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Le paiement n’est pas disponible. Aucune transaction n’a été effectuée.')
    } finally {
      setSubmitting(false)
    }
  }

  if (cart.length === 0) {
    return <div className="page-wrap empty-cart"><div className="empty-state"><ShoppingBag size={30} /><h1>Votre panier est vide.</h1><Link to="/boutique" className="button button-dark">Retour à la boutique <ArrowRight size={16} /></Link></div></div>
  }

  if (checkoutEnabled !== true) {
    return (
      <div className="page-wrap checkout-page">
        <div className="breadcrumbs"><Link to="/panier">Panier</Link><span>/</span><span>Informations de commande</span></div>
        <div className="checkout-pending">
          <span className="eyebrow">{checkoutEnabled === null ? 'VÉRIFICATION' : 'PAIEMENT NON ACTIVÉ'}</span>
          <h1>{checkoutEnabled === null ? 'Vérification du paiement sécurisé.' : 'Aucune commande n’est acceptée pour le moment.'}</h1>
          <p>{checkoutEnabled === null ? 'Nous vérifions les paramètres de paiement sans transmettre vos coordonnées.' : readinessError || 'Les produits, les obligations commerciales, le stock, Stripe et les paramètres de livraison doivent d’abord être validés.'}</p>
          {checkoutEnabled === false && <p>Aucune coordonnée personnelle n’est demandée ni transmise depuis cette page.</p>}
          {checkoutEnabled === false && <Link to="/panier" className="button button-outline"><ArrowLeft size={15} /> Retour au panier</Link>}
        </div>
      </div>
    )
  }

  return (
    <div className="page-wrap checkout-page">
      <div className="breadcrumbs"><Link to="/panier">Panier</Link><span>/</span><span>Informations de commande</span></div>
      <div className="checkout-heading"><span className="eyebrow">DERNIÈRE ÉTAPE</span><h1>Vos informations</h1><p>Les coordonnées nécessaires seront transmises au serveur de commande puis au prestataire de paiement sécurisé. Celui-ci recueillera l’adresse de livraison.</p></div>
      <div className="checkout-layout">
        <form className="checkout-form" onSubmit={submitCheckout}>
          <fieldset>
            <legend>Coordonnées</legend>
            <label className="field-label">Nom complet<input required autoComplete="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <label className="field-label">Adresse e-mail<input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          </fieldset>
          {errorMessage && <p className="form-message is-error checkout-error" role="alert">{errorMessage}</p>}
          <p className="checkout-disclaimer">Aucune information n’est envoyée tant que Stripe et les paramètres commerciaux ne sont pas activés.</p>
          <button type="submit" disabled={submitting} className="button button-dark checkout-submit">{submitting ? 'Vérification…' : 'Vérifier la disponibilité du paiement'} <ArrowRight size={16} /></button>
        </form>
        <aside className="checkout-summary order-summary">
          <h2>Votre sélection</h2>
          {cart.map((line) => {
            const product = getProductById(line.productId)
            return product ? <div className="checkout-summary-line" key={line.productId + line.variantId}><span>{product.name} <small>× {line.quantity}</small></span><strong>{money(product.priceCents * line.quantity)}</strong></div> : null
          })}
          <div className="summary-row"><span>Livraison</span><strong>À confirmer</strong></div>
          <div className="summary-total"><span>Total définitif</span><strong>À confirmer</strong></div>
          <p className="summary-note">Le stock, les frais de livraison, les taxes et les informations légales sont à configurer avant toute commande réelle.</p>
        </aside>
      </div>
    </div>
  )
}

function ConfirmationPage() {
  const [params] = useSearchParams()
  const sessionId = params.get('session_id')
  const [status, setStatus] = useState<'loading' | 'paid' | 'unpaid' | 'error'>(() => sessionId ? 'loading' : 'error')

  useEffect(() => {
    if (!sessionId) return
    let active = true
    verifyCheckout(sessionId)
      .then((result) => { if (active) setStatus(result.paymentStatus === 'paid' ? 'paid' : 'unpaid') })
      .catch((error: unknown) => {
        console.error('La vérification du paiement a échoué.', error)
        if (active) setStatus('error')
      })
    return () => { active = false }
  }, [sessionId])

  return (
    <div className="page-wrap confirmation-page">
      <div className="confirmation-card">
        {status === 'paid' ? <Check size={28} /> : <Leaf size={28} />}
        <span className="eyebrow">MYRTE & MOUSSE</span>
        <h1>{status === 'paid' ? 'Paiement confirmé' : status === 'loading' ? 'Vérification en cours' : 'Paiement non confirmé'}</h1>
        <p>{status === 'paid' ? 'Le prestataire a confirmé le paiement.' : status === 'loading' ? 'Nous vérifions le statut auprès du prestataire de paiement.' : 'Aucun paiement confirmé. Cette page ne confirme jamais une transaction sans validation du prestataire.'}</p>
        {status === 'error' && <p className="form-message is-error">La vérification est indisponible. Consultez le statut directement auprès de votre prestataire de paiement.</p>}
        <Link to="/boutique" className="button button-outline">Retour à la boutique <ArrowRight size={15} /></Link>
      </div>
    </div>
  )
}

function InfoLayout({ kicker, title, intro, children }: { kicker: string; title: ReactNode; intro?: string; children: ReactNode }) {
  return <div className="page-wrap info-page"><div className="page-heading"><span className="eyebrow">{kicker}</span><h1>{title}</h1>{intro && <p>{intro}</p>}</div><div className="info-content">{children}</div></div>
}

function AboutPage() {
  return (
    <InfoLayout kicker="L’INTENTION DERRIÈRE LA MARQUE" title={<>Grandir,<br /><em>à son rythme.</em></>} intro="Myrte & Mousse est un projet de boutique consacré aux gestes simples du soin des plantes d’intérieur.">
      <h2>Une idée, pas une histoire inventée</h2>
      <p>Nous voulons réunir des accessoires utiles au bouturage, au rempotage et au soutien des plantes, avec des descriptions claires et des informations vérifiables. La marque est en préparation : nous ne prétendons pas avoir déjà des clients, une équipe ou des produits testés.</p>
      <h2>Notre promesse de méthode</h2>
      <p>Avant toute commercialisation, les fournisseurs, les produits, les photographies, les délais et les conditions de vente doivent être vérifiés. Les images actuelles sont des photos d’ambiance : elles ne représentent pas les références proposées.</p>
      <p>Les avis de marketplaces ne sont pas présentés comme des avis de notre boutique. Aucun stock, témoignage ou promotion n’est inventé.</p>
      <Link to="/boutique" className="text-link">Voir la sélection en préparation <ArrowRight size={15} /></Link>
    </InfoLayout>
  )
}

function ContactPage() {
  const contactEmail = import.meta.env.VITE_PUBLIC_CONTACT_EMAIL as string | undefined
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!contactEmail) return
    const subject = encodeURIComponent(`Message de ${name}`)
    const body = encodeURIComponent(`${message}\n\nRéponse à : ${email}`)
    window.location.href = `mailto:${contactEmail}?subject=${subject}&body=${body}`
    setSent(true)
  }

  return (
    <InfoLayout kicker="ÉCRIVEZ-NOUS" title="Contact" intro="Le canal de contact définitif doit être configuré avant l’ouverture de la boutique.">
      <form className="contact-form" onSubmit={submit}>
        <label className="field-label">Votre nom<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field-label">Votre adresse e-mail<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field-label">Votre message<textarea required rows={5} value={message} onChange={(event) => setMessage(event.target.value)} /></label>
        {!contactEmail && <p className="form-message">Le formulaire sera activé lorsque l’adresse de contact sera renseignée dans la configuration. Aucune donnée n’est transmise ni enregistrée.</p>}
        {sent && <p className="form-message" role="status">Votre application de messagerie devrait s’ouvrir avec le message préparé.</p>}
        <button type="submit" disabled={!contactEmail} className="button button-dark">Préparer le message <ArrowRight size={16} /></button>
      </form>
    </InfoLayout>
  )
}

function FaqPage() {
  return (
    <InfoLayout kicker="BESOIN D’Y VOIR PLUS CLAIR ?" title="Questions fréquentes" intro="Les informations ci-dessous reflètent l’état actuel du projet, avant le lancement commercial.">
      <details className="faq-item" open><summary>La boutique prend-elle déjà des commandes ? <ChevronDown size={17} /></summary><p>Non. Le panier est une prévisualisation et aucun paiement n’est activé. Les références, le stock et les modalités de vente doivent d’abord être validés.</p></details>
      <details className="faq-item"><summary>Les photos montrent-elles les produits vendus ? <ChevronDown size={17} /></summary><p>Non. Les quatre images sont des visuels d’ambiance. Les photographies exactes des produits et les droits de réutilisation auprès des vendeurs restent à obtenir.</p></details>
      <details className="faq-item"><summary>Les articles ont-ils été testés ? <ChevronDown size={17} /></summary><p>Aucun test produit n’est revendiqué. La qualité, la compatibilité et le descriptif des références doivent être contrôlés avant publication.</p></details>
      <details className="faq-item"><summary>Quels sont les délais de livraison ? <ChevronDown size={17} /></summary><p>Ils ne sont pas encore définis. Les dates affichées par une marketplace ne constituent pas une promesse de livraison de la boutique.</p></details>
      <details className="faq-item"><summary>Les avis affichés sont-ils authentiques ? <ChevronDown size={17} /></summary><p>La boutique ne présente actuellement aucun avis client. Les évaluations fournisseur observées ne sont pas transformées en avis clients.</p></details>
      <details className="faq-item"><summary>Comment fonctionne le code promotionnel ? <ChevronDown size={17} /></summary><p>La validation dépend d’une configuration serveur. Aucun code n’est actif par défaut.</p></details>
    </InfoLayout>
  )
}

function ShippingPage() {
  return <InfoLayout kicker="INFORMATIONS PRATIQUES" title="Livraison" intro="Les conditions logistiques ne sont pas encore configurées."><h2>Avant l’ouverture</h2><p>Les pays desservis, les frais, le mode d’expédition, les délais estimés et le suivi doivent être confirmés avec les fournisseurs et intégrés aux paramètres de paiement.</p><p>Les délais indiqués sur une place de marché peuvent varier selon le pays, la disponibilité et le vendeur. Ils ne sont pas repris ici comme engagement de la boutique.</p><p>Aucune commande n’est actuellement acceptée.</p></InfoLayout>
}

function ReturnsPage() {
  return <InfoLayout kicker="INFORMATIONS PRATIQUES" title="Retours et remboursements" intro="Cette page est un emplacement d’information, pas une politique contractuelle finalisée."><h2>À publier avant toute vente</h2><p>La procédure de rétractation, les exceptions applicables, l’adresse de retour, les délais de remboursement et la prise en charge des frais doivent être définis selon le statut de l’entreprise et le droit applicable.</p><p>Les garanties légales applicables aux consommateurs ne peuvent pas être remplacées par une promesse commerciale. Les conditions exactes seront renseignées avant toute ouverture des commandes.</p><p>Aucun retour de commande n’est possible dans cette prévisualisation, car aucune commande n’est acceptée.</p></InfoLayout>
}

function LegalPage() {
  return <InfoLayout kicker="CADRE LÉGAL" title="Mentions légales" intro="Les champs entre crochets sont obligatoires à renseigner par l’exploitant avant publication."><h2>Éditeur du site</h2><ul className="placeholder-list"><li>Raison sociale : <strong>[À COMPLÉTER]</strong></li><li>Forme juridique et capital : <strong>[À COMPLÉTER]</strong></li><li>Adresse du siège : <strong>[À COMPLÉTER]</strong></li><li>SIREN / RCS : <strong>[À COMPLÉTER]</strong></li><li>Numéro de TVA, le cas échéant : <strong>[À COMPLÉTER]</strong></li><li>Responsable de publication : <strong>[À COMPLÉTER]</strong></li><li>Adresse e-mail et téléphone : <strong>[À COMPLÉTER]</strong></li></ul><h2>Hébergement</h2><ul className="placeholder-list"><li>Hébergeur et adresse : <strong>[À COMPLÉTER APRÈS CHOIX DE L’HÉBERGEUR]</strong></li></ul><p>Ne mettez pas le site en production avant d’avoir remplacé ces champs et fait vérifier les mentions par un professionnel compétent.</p></InfoLayout>
}

function TermsPage() {
  return <InfoLayout kicker="CADRE LÉGAL" title="Conditions générales de vente" intro="Projet de trame non contractuelle — à compléter et faire vérifier avant toute vente."><h2>Informations indispensables à compléter</h2><ul className="placeholder-list"><li>Identité complète du vendeur et coordonnées : <strong>[À COMPLÉTER]</strong></li><li>Produits, caractéristiques essentielles et disponibilité : <strong>[À VALIDER RÉFÉRENCE PAR RÉFÉRENCE]</strong></li><li>Prix TTC, taxes, frais et zones de livraison : <strong>[À CONFIGURER]</strong></li><li>Modes de paiement et prestataire : <strong>[STRIPE NON CONFIGURÉ]</strong></li><li>Délais et modalités d’exécution : <strong>[À CONFIRMER AVEC LE FOURNISSEUR]</strong></li><li>Droit de rétractation, formulaire, retours et remboursements : <strong>[À FAIRE VÉRIFIER]</strong></li><li>Garanties légales et médiateur de la consommation : <strong>[À COMPLÉTER]</strong></li><li>Droit applicable et règlement des litiges : <strong>[À FAIRE VÉRIFIER]</strong></li></ul><p>Aucune commande n’est acceptée tant que ces informations ne sont pas renseignées et validées.</p></InfoLayout>
}

function PrivacyPage() {
  return <InfoLayout kicker="VOS DONNÉES" title="Confidentialité" intro="Cette prévisualisation n’envoie pas de données de formulaire à un service tiers."><h2>Stockage local</h2><p>Le panier et les favoris sont conservés dans le stockage local du navigateur sur votre appareil. Ils ne sont pas synchronisés avec un compte. Vous pouvez les effacer en supprimant les données de site dans votre navigateur.</p><h2>Formulaires</h2><p>La newsletter est inactive. Le formulaire de contact prépare un message dans votre application de messagerie uniquement si une adresse de contact est configurée. Dans le cas contraire, le formulaire reste désactivé.</p><h2>Commande et prestataire de paiement</h2><p>Le paiement est désactivé tant que Stripe, les stocks, les frais et les informations légales ne sont pas configurés. Si le paiement est activé à l’avenir, les informations nécessaires à la commande seront transmises au prestataire selon une notice mise à jour avant lancement.</p><h2>Responsable et droits</h2><p>Responsable de traitement, finalités, base légale, durée de conservation, destinataires et modalités d’exercice des droits : <strong>[À COMPLÉTER AVANT COLLECTE DE DONNÉES]</strong>.</p></InfoLayout>
}

function NotFoundPage() {
  return <div className="page-wrap not-found"><span className="eyebrow">PAGE INTROUVABLE</span><h1>Cette page a pris le chemin des feuilles.</h1><Link to="/" className="button button-dark">Retour à l’accueil <ArrowRight size={16} /></Link></div>
}

export default App
