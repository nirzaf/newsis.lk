import { ArrowRight } from 'lucide-react';

export default function Hero() {
  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden pt-20">
      <div className="absolute inset-0 z-0">
        <div className="w-full h-full bg-gradient-to-br from-bg via-bg-secondary to-bg" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/50 to-transparent" />
      </div>
      
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-[1]">
        <div className="absolute top-[10%] -left-[10%] w-[500px] h-[500px] rounded-full bg-accent/15 blur-[120px] fluid-blob-1" />
        <div className="absolute top-[40%] -right-[10%] w-[600px] h-[600px] rounded-full bg-accent/10 blur-[150px] fluid-blob-2" />
      </div>

      <div className="relative z-10 w-full max-w-7xl mx-auto px-6 lg:px-8 py-12 lg:py-24">
        <div className="flex flex-col lg:flex-row items-center gap-12 lg:gap-24">
          
          {/* Text Content */}
          <div className="w-full lg:w-1/2 text-center lg:text-left flex flex-col items-center lg:items-start">
            <span className="uppercase tracking-[0.35em] text-[11px] font-semibold text-accent mb-6 block border border-accent/30 bg-accent/10 px-4 py-1.5 rounded-full backdrop-blur-md">
              New Arrival
            </span>
            <h1 className="text-5xl md:text-7xl lg:text-8xl font-serif font-bold text-text mb-6 leading-[1.05] tracking-tight">
              Pure Gold <br className="hidden lg:block" />
              <span className="text-text-secondary italic font-light">Radiance</span>
            </h1>
            <p className="text-base md:text-lg text-text-muted mb-10 max-w-xl font-light leading-relaxed">
              Experience the luxury of our new Gold Facial Scrub. Formulated with premium ingredients to reveal your skin's natural, luminous glow.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
              <a 
                href="#collection" 
                className="gloss-highlight flex items-center justify-center gap-3 px-10 py-4 text-xs font-bold tracking-widest bg-text text-bg border border-transparent rounded-full hover:bg-accent hover:text-bg hover:shadow-[0_0_30px_rgba(212,175,55,0.4)] transition-all duration-300"
              >
                Shop Now <ArrowRight className="w-4 h-4" />
              </a>
              <a 
                href="#about" 
                className="flex items-center justify-center px-10 py-4 text-xs font-bold tracking-widest text-text bg-transparent border border-border rounded-full hover:border-accent hover:text-accent transition-all duration-300"
              >
                Our Story
              </a>
            </div>
          </div>

          {/* Image Showcase */}
          <div className="w-full lg:w-1/2 relative group">
            <div className="liquid-glass relative aspect-square md:aspect-[4/5] rounded-[3rem] overflow-hidden p-8 flex items-center justify-center">
              <img 
                src="/assets/Newsis Gold Scrub 500ml.jpg" 
                alt="Newsis Gold Scrub" 
                className="w-full h-full object-contain drop-shadow-2xl mix-blend-multiply dark:mix-blend-normal transition-transform duration-700 group-hover:scale-105"
              />
              {/* Decorative elements */}
              <div className="absolute inset-0 border border-white/20 dark:border-white/5 rounded-[3rem] pointer-events-none" />
              <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-accent/20 blur-3xl rounded-full" />
            </div>
          </div>
          
        </div>
      </div>
    </section>
  );
}
