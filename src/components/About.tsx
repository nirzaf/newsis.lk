import { Target, Eye, Award, Layers, Heart, Lightbulb, MapPin, ShoppingBag } from 'lucide-react';

const reasons = [
  { icon: Award, title: 'Premium Quality', desc: 'Carefully formulated and manufactured with attention to quality.' },
  { icon: Layers, title: 'Wide Product Range', desc: 'Solutions for the everyday needs of men and women.' },
  { icon: Heart, title: 'Trusted Everyday Care', desc: 'Products that fit seamlessly into your daily routine.' },
  { icon: Lightbulb, title: 'Innovation with Purpose', desc: 'Continuously improving to meet evolving customer needs.' },
  { icon: MapPin, title: 'Proudly Sri Lankan', desc: 'A Sri Lankan brand serving local consumers.' },
  { icon: ShoppingBag, title: 'Easy & Secure Shopping', desc: 'Purchase through our official Daraz store.' },
];

export default function About() {
  return (
    <section id="about" className="py-24 bg-[#080808] relative overflow-hidden">
      <div className="absolute top-0 left-0 w-[600px] h-[600px] bg-newsis-accent/5 rounded-full blur-[140px] -translate-y-1/2 -translate-x-1/4" />
      <div className="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
        <div className="text-center mb-20">
          <span className="uppercase tracking-[0.3em] text-sm font-medium text-newsis-accent mb-4 block">Our Story</span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-white">About Newsis</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 mb-24">
          <div className="space-y-6 text-gray-300 font-light leading-relaxed text-lg">
            <p>At Newsis, we believe that personal care is more than a daily routine—it's an expression of confidence, well-being, and self-care. As a proudly Sri Lankan brand, we are dedicated to creating high-quality personal care products that combine trusted ingredients, thoughtful formulations, and consistent performance.</p>
            <p>Our product range includes grooming essentials, hair care, skincare, facial scrubs, shaving products, hair oils, styling products, and wellness solutions designed to meet the everyday needs of men and women alike.</p>
            <p>Every Newsis product is developed with a commitment to quality, reliability, and customer satisfaction.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
              <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700"><Target className="w-32 h-32 text-newsis-accent" /></div>
              <div><h3 className="text-2xl font-serif text-newsis-accent mb-4 relative z-10">Our Mission</h3><p className="text-sm text-gray-300 leading-relaxed relative z-10 font-light">To provide high-quality, affordable personal care products that enhance everyday confidence.</p></div>
            </div>
            <div className="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/40 transition-all duration-500 relative overflow-hidden group hover:-translate-y-1 flex flex-col justify-between">
              <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700"><Eye className="w-32 h-32 text-newsis-accent" /></div>
              <div><h3 className="text-2xl font-serif text-newsis-accent mb-4 relative z-10">Our Vision</h3><p className="text-sm text-gray-300 leading-relaxed relative z-10 font-light">To become one of Sri Lanka's most trusted personal care brands.</p></div>
            </div>
          </div>
        </div>
        <div className="mb-12">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <h3 className="text-3xl md:text-4xl font-serif text-white mb-6">Why Choose Newsis?</h3>
            <p className="text-gray-400 font-light leading-relaxed text-lg">At Newsis, we are committed to creating personal care products that combine quality, reliability, and everyday practicality.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {reasons.map((r) => (
              <div key={r.title} className="liquid-glass p-8 rounded-2xl hover:border-newsis-accent/30 transition-all duration-500 group hover:-translate-y-1">
                <div className="w-12 h-12 rounded-xl bg-newsis-accent/10 flex items-center justify-center mb-6 text-newsis-accent group-hover:scale-110 group-hover:bg-newsis-accent/20 transition-all duration-300">
                  <r.icon className="w-6 h-6" />
                </div>
                <h4 className="text-white font-serif text-xl mb-3">{r.title}</h4>
                <p className="text-gray-400 text-sm leading-relaxed font-light">{r.desc}</p>
              </div>
            ))}
          </div>
          <div className="mt-20 text-center relative z-10">
            <p className="text-2xl md:text-4xl font-serif text-white mb-10"><span className="text-newsis-accent italic">Newsis</span> — Quality Care. Everyday Confidence.</p>
            <a href="#collection" className="gloss-highlight inline-flex items-center justify-center px-10 py-5 text-sm font-bold tracking-widest text-newsis-900 uppercase transition-all duration-500 bg-newsis-accent rounded-full hover:bg-white hover:shadow-[0_0_20px_rgba(255,255,255,0.4)] hover:-translate-y-1">Explore Shop</a>
          </div>
        </div>
      </div>
    </section>
  );
}
