import { useState } from 'react';
import { X, ShoppingBag, Check } from 'lucide-react';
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
          </div>
        </div>
      </div>
    </div>
  );
}
