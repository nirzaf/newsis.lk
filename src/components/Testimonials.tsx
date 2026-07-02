import { Star } from 'lucide-react';
import { testimonials } from '../data/products';

export default function Testimonials() {
  return (
    <section id="feedbacks" className="py-24 bg-bg relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="uppercase tracking-[0.25em] text-[11px] font-semibold text-accent mb-4 block">Testimonials</span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-text tracking-tight leading-[1.15]">Customer Feedback</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {testimonials.map((t) => (
            <div key={t.name} className="liquid-glass p-8 rounded-2xl hover:border-accent/30 transition-all duration-500 flex flex-col justify-between">
              <div>
                <div className="flex text-accent mb-5">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-current" />
                  ))}
                </div>
                <p className="text-text-secondary font-light leading-relaxed mb-8">"{t.quote}"</p>
              </div>
              <div className="flex items-center gap-4 mt-auto border-t border-border-subtle pt-6">
                <div className="w-10 h-10 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-serif font-bold text-lg">
                  {t.initial}
                </div>
                <div>
                  <h4 className="text-text text-sm font-medium">{t.name}</h4>
                  <span className="text-xs text-text-muted uppercase tracking-widest">{t.city}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
