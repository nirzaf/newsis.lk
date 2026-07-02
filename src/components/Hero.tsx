export default function Hero() {
  return (
    <section className="relative h-screen flex items-center justify-center overflow-hidden">
      <div className="absolute inset-0 z-0">
        <div className="w-full h-full bg-gradient-to-br from-bg via-bg-secondary to-bg" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/50 to-transparent" />
      </div>
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-[1]">
        <div className="absolute top-[20%] left-[15%] w-96 h-96 rounded-full bg-accent/15 blur-[120px] fluid-blob-1" />
        <div className="absolute bottom-[20%] right-[10%] w-[500px] h-[500px] rounded-full bg-accent/10 blur-[150px] fluid-blob-2" />
      </div>
      <div className="relative z-10 text-center px-6 max-w-4xl mx-auto mt-20">
        <div className="liquid-glass rounded-3xl p-8 md:p-12 border border-border shadow-[0_20px_50px_rgba(0,0,0,0.15)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <span className="uppercase tracking-[0.35em] text-[11px] font-semibold text-accent mb-5 block">Inspired by the Essence of Care</span>
          <h1 className="text-4xl md:text-7xl font-serif font-bold text-text mb-6 leading-[1.1] tracking-tight">Complete Personal Care for Everyday Confidence</h1>
          <p className="text-base md:text-lg text-text-secondary mb-10 max-w-2xl mx-auto font-light leading-[1.7]">Explore our premium range of personal care solutions, thoughtfully developed with quality ingredients and modern expertise for exceptional results.</p>
          <a href="#collection" className="gloss-highlight inline-flex items-center justify-center px-10 py-4 text-xs font-bold tracking-widest bg-text text-bg border border-transparent rounded-full hover:bg-accent hover:text-bg hover:shadow-[0_0_30px_rgba(212,175,55,0.4)] transition-all duration-300">View Catalog</a>
        </div>
      </div>
    </section>
  );
}
