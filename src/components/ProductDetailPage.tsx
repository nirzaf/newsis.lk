import { useState, useEffect } from 'react';
import { 
  ArrowLeft, 
  ShoppingBag, 
  Check, 
  ExternalLink, 
  ShieldCheck, 
  Award, 
  Sparkles,
  Leaf,
  ClipboardList,
  Clock 
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { products, type Product, type ProductSize } from '../data/products';
import { useCart } from '../context/CartContext';
import { setMetaDescription } from '../lib/meta';
import { setJsonLd, removeJsonLd, SITE_URL } from '../lib/jsonld';

export default function ProductDetailPage() {
  const { id: productId } = useParams<{ id: string }>();
  const { addItem } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [selectedSize, setSelectedSize] = useState<ProductSize | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    const foundProduct = products.find((p) => p.id === productId) || null;
    setProduct(foundProduct);
    if (foundProduct) {
      setSelectedSize(foundProduct.sizes ? foundProduct.sizes[0] : null);
      setQuantity(1);
      setAdded(false);
      document.title = `${foundProduct.name} | Newsis`;
      setMetaDescription(foundProduct.description);

      const imageUrl = `${SITE_URL}${foundProduct.image}`;
      const productUrl = `${SITE_URL}/product/${foundProduct.id}`;
      const price = foundProduct.sizes ? foundProduct.sizes[0].price : foundProduct.price;

      setJsonLd('jsonld-product', {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: foundProduct.name,
        description: foundProduct.description,
        image: [imageUrl],
        brand: { '@type': 'Brand', name: 'Newsis' },
        category: foundProduct.category,
        offers: {
          '@type': 'Offer',
          url: foundProduct.darazLink,
          priceCurrency: 'LKR',
          price: price,
          availability: 'https://schema.org/InStock',
          seller: { '@type': 'Organization', name: 'Newsis' },
        },
      });

      setJsonLd('jsonld-breadcrumb', {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Shop', item: `${SITE_URL}/#collection` },
          { '@type': 'ListItem', position: 3, name: foundProduct.name, item: productUrl },
        ],
      });

      window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
      document.title = 'Product Not Found | Newsis';
      removeJsonLd('jsonld-product');
      removeJsonLd('jsonld-breadcrumb');
    }

    return () => {
      removeJsonLd('jsonld-product');
      removeJsonLd('jsonld-breadcrumb');
    };
  }, [productId]);

  if (!product) {
    return (
      <div className="min-h-screen pt-32 pb-16 flex flex-col items-center justify-center bg-bg text-text">
        <h2 className="text-2xl font-serif font-bold mb-4">Product Not Found</h2>
        <Link to="/#collection" className="inline-flex items-center gap-2 text-accent hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to Catalog
        </Link>
      </div>
    );
  }

  const currentPrice = selectedSize?.price ?? product.price;
  const currentImage = selectedSize?.image ?? product.image;
  const hasSizes = !!product.sizes?.length;

  const handleAddToCart = () => {
    addItem(product, selectedSize, quantity);
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  return (
    <div className="min-h-screen pt-28 pb-16 bg-bg transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        
        {/* Back navigation */}
        <div className="mb-8">
          <Link 
            to="/#collection" 
            className="inline-flex items-center gap-2 text-xs font-bold tracking-widest uppercase text-text-muted hover:text-accent transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Catalog
          </Link>
        </div>

        {/* Product Layout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          
          {/* Left Column: Image Display */}
          <div className="lg:col-span-6 lg:sticky lg:top-28 flex justify-center">
            <div className="rounded-3xl overflow-hidden bg-white border border-stone-200 p-6 sm:p-8 flex items-center justify-center shadow-lg relative group w-fit max-w-full">
              <img 
                src={currentImage} 
                alt={product.name} 
                className="w-auto h-auto max-h-[500px] object-contain transition-transform duration-500 group-hover:scale-105 drop-shadow-2xl"
              />
              <div className="absolute top-6 left-6 flex gap-2">
                <span className="bg-accent/10 border border-accent/20 text-accent text-[9px] sm:text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest font-semibold">
                  {product.category}
                </span>
                <span className="bg-stone-100 border border-stone-200 text-stone-700 text-[9px] sm:text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest font-semibold">
                  {product.gender}
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Details & Actions */}
          <div className="lg:col-span-6 flex flex-col text-left">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-text mb-4 leading-tight">
              {product.name}
            </h1>
            
            <p className="text-text-muted text-base sm:text-lg leading-relaxed font-light mb-8 font-sans">
              {product.description}
            </p>

            <div className="pb-8 border-b border-border-subtle mb-8 space-y-6">
              
              {/* Pricing & Sizing */}
              <div className="flex flex-wrap items-end justify-between gap-6">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-2 block">Price</span>
                  <div className="text-3xl sm:text-4xl font-light text-text">
                    LKR {currentPrice.toFixed(2)}
                  </div>
                </div>

                {hasSizes ? (
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-2 block text-right">Select Size</span>
                    <div className="flex gap-2">
                      {product.sizes!.map((s) => (
                        <button
                          key={s.label}
                          onClick={() => setSelectedSize(s)}
                          className={`px-4 py-2 text-xs rounded-full border transition-all duration-300 cursor-pointer ${
                            selectedSize?.label === s.label
                              ? 'border-accent bg-accent/10 text-accent font-semibold'
                              : 'border-border hover:border-text text-text-muted'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted mb-2 block">Size</span>
                    <span className="text-xs font-semibold text-text px-4 py-2 bg-bg-card rounded-full border border-border">
                      {product.size}
                    </span>
                  </div>
                )}
              </div>

              {/* Badges / Guarantees */}
              <div className="grid grid-cols-3 gap-4 pt-4">
                <div className="flex flex-col items-center p-3 rounded-2xl bg-bg-secondary border border-border text-center">
                  <ShieldCheck className="w-5 h-5 text-accent mb-1.5" />
                  <span className="text-[9px] font-bold uppercase tracking-wider text-text-secondary leading-none">100% Safe</span>
                </div>
                <div className="flex flex-col items-center p-3 rounded-2xl bg-bg-secondary border border-border text-center">
                  <Award className="w-5 h-5 text-accent mb-1.5" />
                  <span className="text-[9px] font-bold uppercase tracking-wider text-text-secondary leading-none">GMP Certified</span>
                </div>
                <div className="flex flex-col items-center p-3 rounded-2xl bg-bg-secondary border border-border text-center">
                  <Sparkles className="w-5 h-5 text-accent mb-1.5" />
                  <span className="text-[9px] font-bold uppercase tracking-wider text-text-secondary leading-none">Premium Care</span>
                </div>
              </div>

            </div>

            {/* Quantity & Cart Actions */}
            <div className="flex flex-col sm:flex-row gap-4 mb-8">
              <div className="flex items-center justify-between bg-bg-secondary rounded-xl border border-border p-1.5 sm:w-36 shrink-0">
                <button 
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="w-10 h-10 flex items-center justify-center hover:text-accent transition-colors text-lg font-bold"
                >
                  -
                </button>
                <span className="w-8 text-center font-semibold text-text">{quantity}</span>
                <button 
                  onClick={() => setQuantity(quantity + 1)}
                  className="w-10 h-10 flex items-center justify-center hover:text-accent transition-colors text-lg font-bold"
                >
                  +
                </button>
              </div>

              <button 
                onClick={handleAddToCart}
                disabled={added}
                className={`gloss-highlight flex-1 flex items-center justify-center gap-2.5 py-4 rounded-xl text-xs font-bold tracking-widest uppercase transition-all duration-300 cursor-pointer shadow-[0_4px_15px_rgba(0,0,0,0.05)] ${
                  added 
                    ? 'bg-green-600 text-white' 
                    : 'bg-accent text-bg hover:bg-text hover:text-bg hover:shadow-[0_0_20px_rgba(212,175,55,0.4)]'
                }`}
              >
                {added ? (
                  <><Check className="w-4 h-4" /> Added to Cart</>
                ) : (
                  <><ShoppingBag className="w-4 h-4" /> Add to Cart</>
                )}
              </button>

              <a 
                href={selectedSize?.link ?? product.darazLink} 
                target="_blank" 
                rel="noopener noreferrer"
                className="gloss-highlight flex items-center justify-center gap-2 px-6 py-4 rounded-xl text-xs font-bold tracking-widest uppercase bg-bg border border-accent text-accent hover:bg-accent hover:text-bg transition-all duration-300"
              >
                <span>Buy on Daraz</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Rich details block */}
            <div className="mt-8 pt-8 space-y-6 text-left">
              
              {/* Key Benefits */}
              {product.benefits && product.benefits.length > 0 && (
                <div className="border border-border rounded-2xl bg-bg-card p-6 shadow-sm">
                  <h3 className="flex items-center gap-3 font-serif text-lg font-bold text-text mb-4 border-b border-border-subtle pb-4">
                    <Leaf className="w-5 h-5 text-accent" />
                    Key Benefits
                  </h3>
                  <ul className="space-y-3">
                    {product.benefits.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-3 text-text-secondary text-sm font-light leading-relaxed font-sans">
                        <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* How to Use */}
              {product.howToUse && (
                <div className="border border-border rounded-2xl bg-bg-card p-6 shadow-sm">
                  <h3 className="flex items-center gap-3 font-serif text-lg font-bold text-text mb-4 border-b border-border-subtle pb-4">
                    <Clock className="w-5 h-5 text-accent" />
                    How To Use
                  </h3>
                  <p className="text-text-secondary text-sm font-light leading-relaxed font-sans">
                    {product.howToUse}
                  </p>
                </div>
              )}

              {/* Why You'll Love It */}
              {product.marketingDetails && (
                <div className="border border-border rounded-2xl bg-bg-card p-6 shadow-sm">
                  <h3 className="flex items-center gap-3 font-serif text-lg font-bold text-text mb-4 border-b border-border-subtle pb-4">
                    <Sparkles className="w-5 h-5 text-accent" />
                    Why You'll Love It
                  </h3>
                  <div className="text-text-secondary text-sm font-light leading-relaxed font-sans">
                    {product.marketingDetails.split('\n\n').map((para, i) => (
                      <p key={i} className="mb-4 last:mb-0">
                        {para}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Product Specifications */}
              <div className="border border-border rounded-2xl bg-bg-card p-6 shadow-sm">
                <h3 className="flex items-center gap-3 font-serif text-lg font-bold text-text mb-4 border-b border-border-subtle pb-4">
                  <ClipboardList className="w-5 h-5 text-accent" />
                  Product Specifications
                </h3>
                <div className="grid grid-cols-2 gap-y-4 gap-x-6 text-sm font-sans pb-2">
                  <div>
                    <span className="text-text-muted text-[10px] block font-bold uppercase tracking-wider mb-0.5">Category</span>
                    <span className="text-text font-medium capitalize">{product.category}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[10px] block font-bold uppercase tracking-wider mb-0.5">Gender Suitability</span>
                    <span className="text-text font-medium capitalize">{product.gender}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[10px] block font-bold uppercase tracking-wider mb-0.5">Volume / Weight</span>
                    <span className="text-text font-medium">{product.size}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[10px] block font-bold uppercase tracking-wider mb-0.5">Quality Standards</span>
                    <span className="text-text font-medium text-xs">ISO 22716:2007 GMP</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-text-muted text-[10px] block font-bold uppercase tracking-wider mb-0.5">Country of Origin</span>
                    <span className="text-text font-medium">Proudly Made in Sri Lanka</span>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
