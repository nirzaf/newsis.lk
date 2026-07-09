import { Link } from 'react-router-dom';

export default function Hero() {
  return (
    <section className="relative pt-28 pb-4 md:pt-36 md:pb-8 flex flex-col items-center justify-center overflow-hidden min-h-[85vh]" aria-label="Hero Showcase">
      {/* Background Banner Image with Vignette Overlay */}
      <div className="absolute inset-0 z-0">
        <img 
          src="/assets/Newsis Banner.jpg" 
          alt="Exquisite skincare lineup backdrop showcasing ingredients" 
          className="w-full h-full object-cover object-center opacity-65 dark:opacity-75 scale-105 transition-transform duration-10000"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/30 to-transparent dark:from-newsis-900 dark:via-newsis-900/40 dark:to-transparent" />
      </div>

      {/* Dynamic Ambient Organic Blobs for Blurred Depth Refraction */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-[1]" aria-hidden="true">
        <div className="absolute top-[20%] left-[15%] w-96 h-96 rounded-full bg-newsis-accent/5 dark:bg-newsis-accent/15 blur-[120px] fluid-blob-1" />
        <div className="absolute bottom-[20%] right-[10%] w-[500px] h-[500px] rounded-full bg-newsis-accent/5 dark:bg-newsis-accent/10 blur-[150px] fluid-blob-2" />
      </div>

      {/* Glass Hero Card Container */}
      <div className="relative z-10 text-center px-4 sm:px-6 max-w-4xl mx-auto w-full">
        <div className="liquid-glass rounded-3xl p-6 sm:p-10 md:p-14 border border-stone-200/30 dark:border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.05)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl">
          <span className="uppercase tracking-[0.4em] text-[10px] sm:text-xs font-semibold text-newsis-accent mb-4 block">
            Inspired by the Essence of Care
          </span>
          <h1 className="text-3xl sm:text-4xl md:text-7xl font-serif font-bold text-stone-900 dark:text-white mb-6 leading-tight drop-shadow-sm">
            Complete Personal Care for Everyday Confidence
          </h1>
          <p className="text-xs sm:text-base md:text-lg text-stone-600 dark:text-gray-300 mb-8 sm:mb-10 max-w-2xl mx-auto font-light leading-relaxed">
            Explore our premium range of personal care solutions, thoughtfully developed with quality ingredients and modern expertise for exceptional results.
          </p>
          <Link
            to="/#collection"
            className="gloss-highlight inline-flex items-center justify-center px-8 sm:px-10 py-3 sm:py-4 text-[10px] sm:text-xs font-bold tracking-widest text-newsis-900 uppercase transition-all duration-300 bg-newsis-accent border border-transparent rounded-full hover:bg-stone-950 dark:hover:bg-white hover:text-white dark:hover:text-newsis-900 hover:shadow-[0_0_30px_rgba(212,175,55,0.4)]"
          >
            View Catalog
          </Link>
        </div>
      </div>
    </section>
  );
}
