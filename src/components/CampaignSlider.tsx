import { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const campaigns = [
  {
    image: '/assets/banners/After Shave Banner 1.jpg',
    alt: 'After Shave Arctic Freshness Campaign Banner',
  },
  {
    image: '/assets/banners/Bayrum Banner 1.jpg',
    alt: 'Bayrum Hair Tonic Campaign Banner',
  },
  {
    image: '/assets/banners/Newsis Ice Cool Banner.jpg',
    alt: 'Ice Cool Hair Tonic Campaign Banner',
  },
  {
    image: '/assets/banners/Rose Tonic Banner 1.jpg',
    alt: 'Rose Hair Tonic Campaign Banner',
  },
  {
    image: '/assets/banners/Shaving Gel Banner 1.jpg',
    alt: 'Newsis Premium Shaving Gels Campaign Banner',
  },
  {
    image: '/assets/banners/Tonico Hair Tonic 1.jpg',
    alt: 'Tonico Hair Tonic Campaign Banner',
  },
  {
    image: '/assets/banners/Uluhal Banner 1.jpg',
    alt: 'Uluhal Massage Hair Tonic Campaign Banner',
  },
];

export default function CampaignSlider() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStartX = useRef(0);
  const autoPlayTimer = useRef<number | null>(null);

  const prevSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === 0 ? campaigns.length - 1 : prev - 1));
  }, []);

  const nextSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === campaigns.length - 1 ? 0 : prev + 1));
  }, []);

  const startAutoPlay = useCallback(() => {
    stopAutoPlay();
    autoPlayTimer.current = window.setInterval(() => {
      nextSlide();
    }, 5000);
  }, [nextSlide]);

  const stopAutoPlay = useCallback(() => {
    if (autoPlayTimer.current !== null) {
      clearInterval(autoPlayTimer.current);
      autoPlayTimer.current = null;
    }
  }, []);

  useEffect(() => {
    startAutoPlay();
    return () => stopAutoPlay();
  }, [startAutoPlay, stopAutoPlay]);

  // Touch and mouse drag handlers
  const handleDragStart = (clientX: number) => {
    stopAutoPlay();
    setIsDragging(true);
    dragStartX.current = clientX;
    setDragOffset(0);
  };

  const handleDragMove = (clientX: number) => {
    if (!isDragging) return;
    const diff = clientX - dragStartX.current;
    setDragOffset(diff);
  };

  const handleDragEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);

    if (trackRef.current) {
      const width = trackRef.current.clientWidth;
      const threshold = width * 0.15; // 15% of width to trigger slide change
      if (dragOffset < -threshold) {
        nextSlide();
      } else if (dragOffset > threshold) {
        prevSlide();
      }
    }
    setDragOffset(0);
    startAutoPlay();
  };

  const onMouseDown = (e: React.MouseEvent) => {
    handleDragStart(e.clientX);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    handleDragMove(e.clientX);
  };

  const onMouseUp = () => {
    handleDragEnd();
  };

  const onTouchStart = (e: React.TouchEvent) => {
    handleDragStart(e.touches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    handleDragMove(e.touches[0].clientX);
  };

  const onTouchEnd = () => {
    handleDragEnd();
  };

  return (
    <section id="hero-campaign-slider" className="relative pt-2 pb-10 bg-[#FAF9F6] dark:bg-newsis-900 overflow-hidden transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div 
          className="relative w-full overflow-hidden rounded-2xl md:rounded-3xl border border-stone-200/40 dark:border-white/10 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_15px_40px_rgb(0,0,0,0.4)]"
          id="campaign-carousel-frame"
          onMouseEnter={stopAutoPlay}
          onMouseLeave={startAutoPlay}
        >
          {/* Track containing all 7 banners */}
          <div
            ref={trackRef}
            id="campaign-track"
            className={`flex select-none cursor-grab active:cursor-grabbing ${
              isDragging ? '' : 'transition-transform duration-700 ease-in-out'
            }`}
            style={{
              transform: `translate3d(calc(-${currentIndex * 100}% + ${dragOffset}px), 0, 0)`,
            }}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onMouseLeave={onMouseUp}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            {campaigns.map((camp, idx) => (
              <div
                key={idx}
                className="flex-shrink-0 w-full aspect-[3/1] overflow-hidden bg-black flex items-center justify-center"
              >
                <img
                  src={camp.image}
                  alt={camp.alt}
                  className="w-full h-full object-cover select-none pointer-events-none"
                />
              </div>
            ))}
          </div>

          {/* Slide Controls */}
          <button
            id="prev-campaign"
            onClick={prevSlide}
            className="absolute left-3 md:left-5 top-1/2 -translate-y-1/2 z-10 bg-white/70 dark:bg-black/40 hover:bg-newsis-accent dark:hover:bg-newsis-accent text-stone-900 dark:text-white hover:text-white dark:hover:text-newsis-900 rounded-full p-2 md:p-3 backdrop-blur-md border border-stone-200/50 dark:border-white/10 flex items-center justify-center transition-all focus:outline-none cursor-pointer"
            aria-label="Previous Campaign Banner"
          >
            <ChevronLeft className="w-4 h-4 md:w-5 md:h-5" />
          </button>
          
          <button
            id="next-campaign"
            onClick={nextSlide}
            className="absolute right-3 md:right-5 top-1/2 -translate-y-1/2 z-10 bg-white/70 dark:bg-black/40 hover:bg-newsis-accent dark:hover:bg-newsis-accent text-stone-900 dark:text-white hover:text-white dark:hover:text-newsis-900 rounded-full p-2 md:p-3 backdrop-blur-md border border-stone-200/50 dark:border-white/10 flex items-center justify-center transition-all focus:outline-none cursor-pointer"
            aria-label="Next Campaign Banner"
          >
            <ChevronRight className="w-4 h-4 md:w-5 md:h-5" />
          </button>

          {/* Indicators */}
          <div
            id="campaign-dots"
            className="absolute bottom-3 md:bottom-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 md:gap-2"
          >
            {campaigns.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentIndex(idx)}
                className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full transition-all duration-300 cursor-pointer ${
                  currentIndex === idx
                    ? 'bg-newsis-accent w-4 sm:w-6'
                    : 'bg-white/40 hover:bg-white/80'
                }`}
                aria-label={`Go to slide ${idx + 1}`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
