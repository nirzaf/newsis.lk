import { useState } from 'react';
import type { Product } from '../data/products';

interface ProductCardProps {
  product: Product;
}

export default function ProductCard({ product }: ProductCardProps) {
  const [selectedSize, setSelectedSize] = useState(
    product.sizes ? product.sizes[0] : null
  );

  const currentPrice = selectedSize?.price ?? product.price;
  const currentImage = selectedSize?.image ?? product.image;
  const currentLink = selectedSize?.link ?? product.darazLink;
  const hasSizes = !!product.sizes?.length;

  return (
    <div className="liquid-glass group flex flex-col rounded-2xl overflow-hidden hover:border-newsis-accent/50 transition-all duration-500 img-zoom-hover">
      <div className="relative aspect-[4/5] overflow-hidden bg-[#e5e5e5]">
        <img src={currentImage} alt={product.name} className="object-cover object-center w-full h-full transition-all duration-300" />
        <div className="absolute top-4 left-4 bg-black/60 backdrop-blur text-[10px] px-3 py-1.5 rounded-full uppercase tracking-widest text-white border border-white/10">
          {product.category === 'men' ? "Men's" : 'Unisex'}
        </div>
      </div>
      <div className="p-6 flex flex-col flex-grow">
        <h3 className="text-xl font-serif text-white mb-2">{product.name}</h3>
        <p className="text-gray-400 text-sm mb-6 leading-relaxed font-light">{product.description}</p>
        <div className="mt-auto">
          <div className="flex items-center justify-between pt-4 border-t border-white/5">
            <span className="text-2xl font-light text-white">LKR {currentPrice.toFixed(2)}</span>
            {hasSizes ? (
              <div className="relative">
                <select
                  value={selectedSize?.label}
                  onChange={(e) => {
                    const s = product.sizes!.find((s) => s.label === e.target.value);
                    if (s) setSelectedSize(s);
                  }}
                  className="bg-white/5 border border-white/10 text-white text-xs rounded-full py-1.5 pl-3 pr-8 appearance-none cursor-pointer outline-none hover:bg-white/10 transition-colors"
                >
                  {product.sizes!.map((s) => (
                    <option key={s.label} value={s.label} className="bg-newsis-900 text-white">{s.label}</option>
                  ))}
                </select>
                <svg className="w-3.5 h-3.5 text-white/50 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
              </div>
            ) : (
              <span className="text-[11px] font-medium text-gray-300 px-3 py-1 bg-white/5 rounded-full border border-white/10">{product.size}</span>
            )}
          </div>
          <a
            href={currentLink}
            target="_blank"
            rel="noopener noreferrer"
            className="gloss-highlight mt-4 flex items-center justify-center w-full py-3 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent rounded-xl hover:bg-white hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]"
          >
            Buy on Daraz
          </a>
        </div>
      </div>
    </div>
  );
}
