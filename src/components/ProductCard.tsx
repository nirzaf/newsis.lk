import { useState } from 'react';
import { ShoppingBag, Eye } from 'lucide-react';
import type { Product } from '../data/products';
import { useCart } from '../context/CartContext';
import ProductDetailModal from './ProductDetailModal';

interface ProductCardProps {
  product: Product;
}

export default function ProductCard({ product }: ProductCardProps) {
  const [selectedSize, setSelectedSize] = useState(
    product.sizes ? product.sizes[0] : null
  );
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const { addItem } = useCart();

  const currentPrice = selectedSize?.price ?? product.price;
  const currentImage = selectedSize?.image ?? product.image;
  const hasSizes = !!product.sizes?.length;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    addItem(product, selectedSize, 1);
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  };

  return (
    <>
      <div 
        className="liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-accent/50 transition-all duration-500 cursor-pointer"
        onClick={() => setIsModalOpen(true)}
      >
        <div className="relative aspect-[4/5] overflow-hidden bg-bg-secondary img-zoom-hover">
          <img src={currentImage} alt={product.name} className="object-cover object-center w-full h-full transition-all duration-500 group-hover:scale-105" />
          <div className="absolute top-4 left-4 bg-text/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-bg border border-border">
            {product.category}
          </div>
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center backdrop-blur-[2px]">
            <span className="flex items-center gap-2 bg-bg/90 text-text px-4 py-2 rounded-full text-xs font-semibold tracking-widest uppercase shadow-xl transform translate-y-4 group-hover:translate-y-0 transition-all duration-300">
              <Eye className="w-4 h-4" /> Quick View
            </span>
          </div>
        </div>
        <div className="p-6 flex flex-col flex-grow bg-bg-card">
          <div className="mb-2">
            <span className="text-[10px] text-text-muted uppercase tracking-wider">{product.gender}</span>
          </div>
          <h3 className="text-xl font-serif text-text mb-2 line-clamp-1">{product.name}</h3>
          <p className="text-text-muted text-sm mb-6 leading-relaxed font-light line-clamp-2">{product.description}</p>
          <div className="mt-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pt-4 border-t border-border-subtle">
              <span className="text-2xl font-light text-text">LKR {currentPrice.toFixed(2)}</span>
              {hasSizes ? (
                <div className="relative">
                  <select
                    value={selectedSize?.label}
                    onChange={(e) => {
                      const s = product.sizes!.find((s) => s.label === e.target.value);
                      if (s) setSelectedSize(s);
                    }}
                    className="bg-bg border border-border text-text text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:border-accent/50 transition-colors"
                  >
                    {product.sizes!.map((s) => (
                      <option key={s.label} value={s.label} className="bg-bg text-text">{s.label}</option>
                    ))}
                  </select>
                  <svg className="w-3.5 h-3.5 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                </div>
              ) : (
                <span className="text-[11px] font-medium text-text-secondary px-3 py-1 bg-bg-card rounded-full border border-border">{product.size}</span>
              )}
            </div>
            <button
              onClick={handleAddToCart}
              disabled={added}
              className={`gloss-highlight mt-4 flex items-center justify-center gap-2 w-full py-3 text-xs font-bold tracking-widest uppercase transition-all duration-300 rounded-xl ${
                added 
                  ? 'bg-green-600 text-white' 
                  : 'bg-accent text-bg hover:bg-text hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]'
              }`}
            >
              {added ? 'Added!' : <><ShoppingBag className="w-4 h-4" /> Add to Cart</>}
            </button>
          </div>
        </div>
      </div>

      <ProductDetailModal 
        product={product} 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
      />
    </>
  );
}
