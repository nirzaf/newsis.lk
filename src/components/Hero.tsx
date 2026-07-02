export default function Hero() {
  return (
    <section className="relative h-screen flex items-center justify-center overflow-hidden">
      <div className="absolute inset-0 z-0">
        <div className="w-full h-full bg-gradient-to-br from-newsis-900 via-[#1a1a2e] to-newsis-900" />
        <div className="absolute inset-0 bg-gradient-to-t from-newsis-900 via-newsis-900/50 to-transparent" />
      </div>
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-[1]">
        <div className="absolute top-[20%] left-[15%] w-96 h-96 rounded-full bg-newsis-accent/15 blur-[120px] fluid-blob-1" />
        <div className="absolute bottom-[20%] right-[10%] w-[500px] h-[500px] rounded-full bg-newsis-accent/10 blur-[150px] fluid-blob-2" />
      </div>
      <div className="relative z-10 text-center px-6 max-w-4xl mx-auto mt-20">
        <div className="liquid-glass rounded-3xl p-8 md:p-12 border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <span className="uppercase tracking-[0.4em] text-xs font-semibold text-newsis-accent mb-4 block">Inspired by the Essence of Care</span>
          <h1 className="text-4xl md:text-7xl font-serif font-bold text-white mb-6 leading-tight drop-shadow-md">Complete Personal Care for Everyday Confidence</h1>
          <p className="text-base md:text-lg text-gray-300 mb-10 max-w-2xl mx-auto font-light leading-relaxed">Explore our premium range of personal care solutions, thoughtfully developed with quality ingredients and modern expertise for exceptional results.</p>
          <a href="#collection" className="gloss-highlight inline-flex items-center justify-center px-10 py-4 text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-white border border-transparent rounded-full hover:bg-newsis-accent hover:shadow-[0_0_30px_rgba(212,175,55,0.4)]">View Catalog</a>
        </div>
      </div>
    </section>
  );
}
