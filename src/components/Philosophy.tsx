export default function Philosophy() {
  return (
    <section id="philosophy" className="py-24 bg-bg-secondary relative overflow-hidden">
      <div className="absolute top-0 right-0 w-[800px] h-[800px] bg-accent/5 rounded-full blur-[140px] -translate-y-1/2 translate-x-1/3" />
      <div className="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="liquid-glass p-3 rounded-3xl border border-border">
            <img src="/assets/Group.jpg" alt="Newsis Product Lineup" className="rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.1)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] transition-all duration-700 object-cover w-full h-auto max-h-[600px]" />
          </div>
          <div className="liquid-glass p-8 md:p-12 rounded-3xl border border-border backdrop-blur-xl">
            <span className="uppercase tracking-[0.2em] text-[11px] font-bold text-accent mb-4 block">The Newsis Standard</span>
            <h2 className="text-4xl md:text-5xl font-serif font-bold text-text mb-6 tracking-tight leading-[1.15]">Inspired by quality. Defined by care.</h2>
            <p className="text-text-secondary mb-6 text-base font-light leading-[1.7]">We believe great personal care is built on trust, quality, and purpose.</p>
            <div className="grid grid-cols-2 gap-8 py-8 border-t border-border">
              <div>
                <h4 className="text-text font-serif text-2xl mb-2 block">100%</h4>
                <p className="text-xs text-text-muted uppercase tracking-wider">Cruelty Free</p>
              </div>
              <div>
                <h4 className="text-text font-serif text-2xl mb-2 block">ISO 22716:2007</h4>
                <p className="text-xs text-text-muted uppercase tracking-wider">GMP Certified Company</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
