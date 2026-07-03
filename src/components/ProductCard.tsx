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
        className="liquid-glass group flex flex-col rounded-xl sm:rounded-2xl overflow-hidden hover:border-accent/50 transition-all duration-500 cursor-pointer"
        onClick={() => setIsModalOpen(true)}
      >
        <div className="relative aspect-[4/5] overflow-hidden bg-bg-secondary img-zoom-hover">
          <img src={currentImage} alt={product.name} className="object-cover object-center w-full h-full transition-all duration-500 group-hover:scale-105" />
          <div className="absolute top-2 left-2 sm:top-4 sm:left-4 bg-text/60 backdrop-blur text-[8px] sm:text-[10px] px-2 py-0.5 sm:px-3 sm:py-1.5 rounded-full uppercase tracking-widest text-bg border border-border">
            {product.category}
          </div>
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center backdrop-blur-[2px]">
            <span className="flex items-center gap-2 bg-bg/90 text-text px-4 py-2 rounded-full text-xs font-semibold tracking-widest uppercase shadow-xl transform translate-y-4 group-hover:translate-y-0 transition-all duration-300">
              <Eye className="w-4 h-4" /> Quick View
            </span>
          </div>
        </div>
        <div className="p-3 sm:p-6 flex flex-col flex-grow bg-bg-card">
          <div className="mb-1">
            <span className="text-[9px] sm:text-[10px] text-text-muted uppercase tracking-wider">{product.gender}</span>
          </div>
          <h3 className="text-xs sm:text-base md:text-lg lg:text-xl font-serif text-text mb-1 sm:mb-2 line-clamp-2 min-h-[2rem] sm:min-h-[2.5rem] md:min-h-[3rem] lg:min-h-[3.5rem] leading-snug">{product.name}</h3>
          <p className="hidden sm:block text-text-muted text-xs sm:text-sm mb-6 leading-relaxed font-light line-clamp-2">{product.description}</p>
          <div className="mt-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between pt-1.5 sm:pt-4 border-t border-border-subtle gap-1.5">
              <span className="text-xs sm:text-lg md:text-2xl font-light text-text leading-none">LKR {currentPrice.toFixed(2)}</span>
              {hasSizes ? (
                <div className="relative w-full xl:w-auto">
                  <select
                    value={selectedSize?.label}
                    onChange={(e) => {
                      const s = product.sizes!.find((s) => s.label === e.target.value);
                      if (s) setSelectedSize(s);
                    }}
                    className="w-full bg-bg border border-border text-text text-[9px] sm:text-xs rounded-full py-1 sm:py-1.5 pl-2 sm:pl-3 pr-6 sm:pr-8 appearance-none cursor-pointer outline-none hover:border-accent/50 transition-colors"
                  >
                    {product.sizes!.map((s) => (
                      <option key={s.label} value={s.label} className="bg-bg text-text">{s.label}</option>
                    ))}
                  </select>
                  <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-text-muted absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                </div>
              ) : (
                <span className="text-[8px] sm:text-[11px] font-medium text-text-secondary px-1.5 py-0.5 sm:px-3 sm:py-1 bg-bg-card rounded-full border border-border text-center">{product.size}</span>
              )}
            </div>
            <button
              onClick={handleAddToCart}
              disabled={added}
              className={`gloss-highlight mt-2 sm:mt-4 flex items-center justify-center gap-2 w-full py-1.5 sm:py-3 text-[9px] sm:text-xs font-bold tracking-wider sm:tracking-widest uppercase transition-all duration-300 rounded-lg sm:rounded-xl ${
                added 
                  ? 'bg-green-600 text-white' 
                  : 'bg-accent text-bg hover:bg-text hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]'
              }`}
            >
              {added ? 'Added!' : <><ShoppingBag className="w-4 h-4 shrink-0" /> Add to Cart</>}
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
