import { Star } from 'lucide-react';
import { testimonials } from '../data/products';

export default function Testimonials() {
  return (
    <section id="feedbacks" className="py-24 bg-newsis-900 relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="uppercase tracking-[0.3em] text-sm font-medium text-newsis-accent mb-4 block">Testimonials</span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-white">Customer Feedback</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {testimonials.map((t) => (
            <div key={t.name} className="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 flex flex-col justify-between">
              <div>
                <div className="flex text-newsis-accent mb-5">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-current" />
                  ))}
                </div>
                <p className="text-gray-300 font-light leading-relaxed mb-8">"{t.quote}"</p>
              </div>
              <div className="flex items-center gap-4 mt-auto border-t border-white/5 pt-6">
                <div className="w-10 h-10 rounded-full bg-newsis-accent/10 border border-newsis-accent/20 flex items-center justify-center text-newsis-accent font-serif font-bold text-lg">
                  {t.initial}
                </div>
                <div>
                  <h4 className="text-white text-sm font-medium">{t.name}</h4>
                  <span className="text-xs text-gray-500 uppercase tracking-widest">{t.city}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
