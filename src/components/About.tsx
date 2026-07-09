import { useEffect } from 'react';
import { Target, Eye, Award, Layers, Heart, Lightbulb, MapPin, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { setMetaDescription } from '../lib/meta';

const reasons = [
  { icon: Award, title: 'Premium Quality', desc: 'Carefully formulated and manufactured with attention to quality.' },
  { icon: Layers, title: 'Wide Product Range', desc: 'Solutions for the everyday needs of men and women.' },
  { icon: Heart, title: 'Trusted Everyday Care', desc: 'Products that fit seamlessly into your daily routine.' },
  { icon: Lightbulb, title: 'Innovation with Purpose', desc: 'Continuously improving to meet evolving customer needs.' },
  { icon: MapPin, title: 'Proudly Sri Lankan', desc: 'A Sri Lankan brand serving local consumers.' },
  { icon: ShoppingBag, title: 'Easy & Secure Shopping', desc: 'Purchase through our official Daraz store.' },
];

export default function About() {
  useEffect(() => {
    document.title = 'About Us | Newsis - Premium Skincare & Cosmetics';
    setMetaDescription(
      'Learn about Newsis — a trusted Sri Lankan personal care brand crafting premium, GMP-certified grooming and skincare products in Kandy, Sri Lanka.'
    );
  }, []);

  return (
    <div id="about-page-view" className="transition-opacity duration-300">
      {/* About Us Header Banner */}
      <section className="relative min-h-[35vh] pt-32 pb-16 flex items-center justify-center overflow-hidden bg-bg-secondary border-b border-border-subtle transition-colors duration-300">
        <div className="absolute inset-0 z-0">
          <img
            src="/assets/Newsis Banner.jpg"
            alt="Skincare Backdrop"
            className="w-full h-full object-cover opacity-[0.06] dark:opacity-20 scale-105"
          />
        </div>
        <div className="relative z-10 text-center px-4 max-w-4xl mx-auto">
          <span className="uppercase tracking-[0.4em] text-[10px] sm:text-xs font-semibold text-accent mb-3 block">Our Heritage</span>
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-serif font-bold text-text leading-tight">About Newsis Cosmetics</h1>
        </div>
      </section>

      {/* Detailed Corporate Context & Story */}
      <section className="py-20 bg-bg transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 mb-24">
            <div className="space-y-6 text-text-secondary font-light leading-relaxed text-lg">
              <h2 className="text-3xl font-serif font-bold text-text mb-4">Our Commitment To You</h2>
              <p>At Newsis, we believe that personal care is more than a daily routine—it's an expression of confidence, well-being, and self-care. As a proudly Sri Lankan brand, we are dedicated to creating high-quality personal care products that combine trusted ingredients, thoughtful formulations, and consistent performance.</p>
              <p>Our product range includes grooming essentials, hair care, skincare, facial scrubs, shaving products, hair oils, styling products, and wellness solutions designed to meet the everyday needs of <strong className="text-accent">men and women</strong> alike.</p>
              <p>Every Newsis product is developed with a commitment to quality, reliability, and customer satisfaction. From refreshing grooming essentials to nourishing hair and skin care solutions, we strive to deliver products that help people look and feel their best every day.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="liquid-glass p-8 rounded-2xl border border-border hover:border-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700" aria-hidden="true">
                  <Target className="w-32 h-32 text-accent" />
                </div>
                <div>
                  <h3 className="text-2xl font-serif text-accent mb-4 relative z-10">Our Mission</h3>
                  <p className="text-sm text-text-secondary leading-relaxed relative z-10 font-light">To provide high-quality, affordable personal care products that enhance everyday confidence while maintaining the highest standards of quality, safety, and customer satisfaction.</p>
                </div>
              </div>
              <div className="liquid-glass p-8 rounded-2xl border border-border hover:border-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700" aria-hidden="true">
                  <Eye className="w-32 h-32 text-accent" />
                </div>
                <div>
                  <h3 className="text-2xl font-serif text-accent mb-4 relative z-10">Our Vision</h3>
                  <p className="text-sm text-text-secondary leading-relaxed relative z-10 font-light">To become one of Sri Lanka's most trusted personal care brands, recognized for innovation, quality, and products that improve the daily lives of our customers.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mb-12">
            <div className="text-center mb-16 max-w-3xl mx-auto">
              <h3 className="text-3xl md:text-4xl font-serif text-text mb-6 tracking-tight leading-[1.15]">Why Choose Newsis?</h3>
              <p className="text-text-muted font-light leading-relaxed text-lg">At Newsis, we are committed to creating personal care products that combine quality, reliability, and everyday practicality. Every product is thoughtfully developed to help you look and feel your best.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {reasons.map((r) => (
                <div key={r.title} className="liquid-glass p-8 rounded-2xl border border-border hover:border-accent/30 transition-all duration-500 group hover:-translate-y-1">
                  <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center mb-6 text-accent group-hover:scale-110 group-hover:bg-accent/20 transition-all duration-300">
                    <r.icon className="w-6 h-6" />
                  </div>
                  <h4 className="text-text font-serif text-xl mb-3">{r.title}</h4>
                  <p className="text-text-muted text-sm leading-relaxed font-light">{r.desc}</p>
                </div>
              ))}
            </div>
            <div className="mt-20 text-center relative z-10">
              <p className="text-2xl md:text-4xl font-serif text-text mb-10"><span className="text-accent italic">Newsis</span> — Quality Care. Everyday Confidence.</p>
              <Link to="/#collection" className="gloss-highlight inline-flex items-center justify-center px-10 py-5 text-sm font-bold tracking-widest text-bg uppercase transition-all duration-500 bg-accent rounded-full hover:bg-text hover:shadow-[0_0_20px_rgba(255,255,255,0.4)] hover:-translate-y-1">Back to Shop</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
