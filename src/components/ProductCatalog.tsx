import { useState } from 'react';
import { products } from '../data/products';
import ProductCard from './ProductCard';

type Filter = 'all' | 'hair' | 'shave' | 'skin' | 'wellness';

export default function ProductCatalog() {
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = filter === 'all' ? products : products.filter((p) => p.category === filter);

  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'hair', label: 'Hair Care' },
    { value: 'shave', label: 'Shaving' },
    { value: 'skin', label: 'Skin & Body' },
    { value: 'wellness', label: 'Wellness' },
  ];

  return (
    <section id="collection" className="py-24 bg-bg relative">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-16 gap-6 w-full">
          <div>
            <h2 className="text-3xl md:text-5xl font-serif font-bold text-text mb-4 tracking-tight leading-[1.15]">Signature Series</h2>
            <p className="text-text-muted max-w-xl">Explore our full lineup. Select your preferred size to view pricing variations.</p>
          </div>
          <div className="flex gap-2 p-1.5 rounded-full border border-border-subtle bg-bg-card backdrop-blur-md max-w-full overflow-x-auto no-scrollbar flex-nowrap shrink-0">
            {filters.map((f) => (
              <button
                key={f.value}
                onClick={() => setFilter(f.value)}
                className={`shrink-0 px-4 sm:px-6 py-2 sm:py-2.5 rounded-full text-[10px] sm:text-xs uppercase tracking-widest transition-all duration-300 cursor-pointer ${
                  filter === f.value
                    ? 'bg-accent text-bg font-bold'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-8">
          {filtered.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </section>
  );
}
