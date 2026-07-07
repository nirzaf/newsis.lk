import { useState, useEffect } from 'react';
import { 
  X,
  ShoppingBag,
  Check,
  Leaf,
  Sparkles,
  ClipboardList,
  Clock 
} from 'lucide-react';
import type { Product } from '../data/products';
import { useCart } from '../context/CartContext';

interface ProductDetailModalProps {
  product: Product;
  isOpen: boolean;
  onClose: () => void;
}

export default function ProductDetailModal({ product, isOpen, onClose }: ProductDetailModalProps) {
  const [selectedSize, setSelectedSize] = useState(
    product.sizes ? product.sizes[0] : null
  );
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const { addItem } = useCart();

  // Reset states when product changes
  useEffect(() => {
    setSelectedSize(product.sizes ? product.sizes[0] : null);
    setQuantity(1);
    setAdded(false);
  }, [product]);

  if (!isOpen) return null;

  const currentPrice = selectedSize?.price ?? product.price;
  const currentImage = selectedSize?.image ?? product.image;
  const hasSizes = !!product.sizes?.length;

  const handleAddToCart = () => {
    addItem(product, selectedSize, quantity);
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
      onClose();
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />
      
      <div className="relative bg-bg w-full max-w-4xl rounded-3xl overflow-hidden shadow-2xl flex flex-col md:flex-row max-h-[90vh]">
        <button 
          onClick={onClose}
          className="absolute top-4 right-4 z-10 p-2 bg-bg/50 hover:bg-bg rounded-full text-text transition-colors backdrop-blur-md"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Image Section */}
        <div className="w-full md:w-1/2 bg-bg-secondary relative flex items-center justify-center p-8">
          <img 
            src={currentImage} 
            alt={product.name} 
            className="w-full max-w-sm h-auto object-contain drop-shadow-2xl mix-blend-multiply dark:mix-blend-normal"
          />
          <div className="absolute top-6 left-6 bg-text/80 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-bg border border-border font-medium">
            {product.category}
          </div>
        </div>

        {/* Details Section */}
        <div className="w-full md:w-1/2 p-8 md:p-12 flex flex-col overflow-y-auto">
          <div className="mb-2">
            <span className="text-accent text-xs font-bold tracking-widest uppercase">{product.gender}</span>
          </div>
          <h2 className="text-3xl md:text-4xl font-serif font-bold text-text mb-4 leading-tight">
            {product.name}
          </h2>
          <p className="text-text-muted text-base leading-relaxed font-light mb-8">
            {product.description}
          </p>
          
          <div className="mt-auto space-y-8">
            {/* Price & Size */}
            <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-border-subtle">
              <div>
                <p className="text-sm text-text-muted mb-1">Price</p>
                <div className="text-4xl font-light text-text">
                  LKR {currentPrice.toFixed(2)}
                </div>
              </div>

              {hasSizes ? (
                <div>
                  <p className="text-sm text-text-muted mb-2 text-right">Select Size</p>
                  <div className="flex gap-2">
                    {product.sizes!.map((s) => (
                      <button
                        key={s.label}
                        onClick={() => setSelectedSize(s)}
                        className={`px-4 py-2 text-sm rounded-full border transition-all duration-300 ${
                          selectedSize?.label === s.label
                            ? 'border-accent bg-accent/10 text-accent font-medium'
                            : 'border-border-subtle hover:border-text text-text-muted'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-right">
                  <p className="text-sm text-text-muted mb-1">Size</p>
                  <span className="text-sm font-medium text-text px-4 py-2 bg-bg-card rounded-full border border-border">
                    {product.size}
                  </span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-4">
              <div className="flex items-center bg-bg-secondary rounded-xl border border-border p-1">
                <button 
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="w-12 h-12 flex items-center justify-center hover:text-accent transition-colors text-xl"
                >
                  -
                </button>
                <span className="w-8 text-center font-medium text-text">{quantity}</span>
                <button 
                  onClick={() => setQuantity(quantity + 1)}
                  className="w-12 h-12 flex items-center justify-center hover:text-accent transition-colors text-xl"
                >
                  +
                </button>
              </div>
              
              <button 
                onClick={handleAddToCart}
                disabled={added}
                className={`flex-1 flex items-center justify-center gap-2 py-4 rounded-xl text-sm font-bold tracking-widest uppercase transition-all duration-300 ${
                  added 
                    ? 'bg-green-600 text-white' 
                    : 'bg-accent text-bg hover:bg-text hover:shadow-[0_0_20px_rgba(212,175,55,0.4)]'
                }`}
              >
                {added ? (
                  <><Check className="w-5 h-5" /> Added to Cart</>
                ) : (
                  <><ShoppingBag className="w-5 h-5" /> Add to Cart</>
                )}
              </button>
            </div>

            {/* Rich details block */}
            <div className="mt-8 border-t border-border-subtle pt-6 space-y-6 text-left">
              
              {/* Key Benefits */}
              {product.benefits && product.benefits.length > 0 && (
                <div className="border border-border rounded-xl bg-bg-card p-5 shadow-sm">
                  <h3 className="flex items-center gap-2.5 font-serif text-sm font-bold text-text mb-3 border-b border-border-subtle pb-3">
                    <Leaf className="w-4 h-4 text-accent" />
                    Key Benefits
                  </h3>
                  <ul className="space-y-2">
                    {product.benefits.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-text-secondary text-xs font-light leading-relaxed font-sans">
                        <Check className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* How to Use */}
              {product.howToUse && (
                <div className="border border-border rounded-xl bg-bg-card p-5 shadow-sm">
                  <h3 className="flex items-center gap-2.5 font-serif text-sm font-bold text-text mb-3 border-b border-border-subtle pb-3">
                    <Clock className="w-4 h-4 text-accent" />
                    How To Use
                  </h3>
                  <p className="text-text-secondary text-xs font-light leading-relaxed font-sans">
                    {product.howToUse}
                  </p>
                </div>
              )}

              {/* Why You'll Love It */}
              {product.marketingDetails && (
                <div className="border border-border rounded-xl bg-bg-card p-5 shadow-sm">
                  <h3 className="flex items-center gap-2.5 font-serif text-sm font-bold text-text mb-3 border-b border-border-subtle pb-3">
                    <Sparkles className="w-4 h-4 text-accent" />
                    Why You'll Love It
                  </h3>
                  <div className="text-text-secondary text-xs font-light leading-relaxed font-sans">
                    {product.marketingDetails.split('\n\n').map((para, i) => (
                      <p key={i} className="mb-2 last:mb-0">
                        {para}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Product Specifications */}
              <div className="border border-border rounded-xl bg-bg-card p-5 shadow-sm">
                <h3 className="flex items-center gap-2.5 font-serif text-sm font-bold text-text mb-3 border-b border-border-subtle pb-3">
                  <ClipboardList className="w-4 h-4 text-accent" />
                  Product Specifications
                </h3>
                <div className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs font-sans pb-1">
                  <div>
                    <span className="text-text-muted text-[9px] block font-bold uppercase tracking-wider mb-0.5">Category</span>
                    <span className="text-text font-medium capitalize">{product.category}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[9px] block font-bold uppercase tracking-wider mb-0.5">Gender Suitability</span>
                    <span className="text-text font-medium capitalize">{product.gender}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[9px] block font-bold uppercase tracking-wider mb-0.5">Volume / Weight</span>
                    <span className="text-text font-medium">{product.size}</span>
                  </div>
                  <div>
                    <span className="text-text-muted text-[9px] block font-bold uppercase tracking-wider mb-0.5">Quality Standards</span>
                    <span className="text-text font-medium text-[11px]">ISO 22716:2007 GMP</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-text-muted text-[9px] block font-bold uppercase tracking-wider mb-0.5">Country of Origin</span>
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
