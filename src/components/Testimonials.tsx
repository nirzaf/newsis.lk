import { useState, useEffect, useRef, useCallback } from 'react';
import { Star, ChevronLeft, ChevronRight } from 'lucide-react';
import { testimonials } from '../data/products';

export default function Testimonials() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(3);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStartX = useRef(0);
  const autoPlayTimer = useRef<number | null>(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768) {
        setVisibleCount(1);
      } else if (window.innerWidth < 1024) {
        setVisibleCount(2);
      } else {
        setVisibleCount(3);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const maxIndex = Math.max(0, testimonials.length - visibleCount);

  const prevSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === 0 ? maxIndex : prev - 1));
  }, [maxIndex]);

  const nextSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === maxIndex ? 0 : prev + 1));
  }, [maxIndex]);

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
      const width = trackRef.current.clientWidth / visibleCount;
      const threshold = width * 0.15; // 15% shift to trigger next/prev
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
    <section id="feedbacks" className="py-24 bg-[#FAF9F6] dark:bg-newsis-900 relative overflow-hidden transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="uppercase tracking-[0.3em] text-sm font-medium text-accent mb-4 block">Testimonials</span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-text tracking-tight leading-tight">Customer Feedback</h2>
          <p className="text-text-muted mt-4 max-w-xl mx-auto font-light">
            See how our premium formulation range is elevating daily personal routines all over Sri Lanka. Swipe or use the controls below to explore.
          </p>
        </div>

        {/* Carousel Outer Viewport Wrapper */}
        <div 
          className="relative max-w-6xl mx-auto overflow-hidden px-2 sm:px-12" 
          id="feedback-carousel-container"
          onMouseEnter={stopAutoPlay}
          onMouseLeave={startAutoPlay}
        >
          {/* Slider track holding slides */}
          <div
            ref={trackRef}
            id="feedback-track"
            className={`flex select-none cursor-grab active:cursor-grabbing ${
              isDragging ? '' : 'transition-transform duration-500 ease-out'
            }`}
            style={{
              transform: `translate3d(calc(-${currentIndex * (100 / visibleCount)}% + ${dragOffset}px), 0, 0)`,
            }}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onMouseLeave={onMouseUp}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            {testimonials.map((t) => (
              <div 
                key={t.name} 
                className="flex-shrink-0 w-full md:w-1/2 lg:w-1/3 px-4"
              >
                <div className="liquid-glass p-8 rounded-2xl border border-border hover:border-accent/30 transition-all duration-500 flex flex-col justify-between h-full min-h-[320px]">
                  <div>
                    <div className="flex text-accent mb-5">
                      {[...Array(5)].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-current" />
                      ))}
                    </div>
                    <p className="text-text-secondary font-light leading-relaxed mb-8">"{t.quote}"</p>
                  </div>
                  <div className="flex items-center gap-4 mt-auto border-t border-border pt-6">
                    <div className="w-10 h-10 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-serif font-bold text-lg">
                      {t.initial}
                    </div>
                    <div>
                      <h4 className="text-text text-sm font-medium">{t.name}</h4>
                      <span className="text-xs text-text-muted uppercase tracking-widest">{t.city}</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Slide Controls */}
          <button
            id="prev-feedback"
            onClick={prevSlide}
            className="absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 z-10 bg-bg-card hover:bg-accent text-text hover:text-bg rounded-full p-2 md:p-3 shadow-md border border-border flex items-center justify-center transition-all focus:outline-none cursor-pointer"
            aria-label="Previous Testimonial"
          >
            <ChevronLeft className="w-4 h-4 md:w-5 md:h-5" />
          </button>
          
          <button
            id="next-feedback"
            onClick={nextSlide}
            className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 z-10 bg-bg-card hover:bg-accent text-text hover:text-bg rounded-full p-2 md:p-3 shadow-md border border-border flex items-center justify-center transition-all focus:outline-none cursor-pointer"
            aria-label="Next Testimonial"
          >
            <ChevronRight className="w-4 h-4 md:w-5 md:h-5" />
          </button>

          {/* Indicators */}
          <div
            id="feedback-dots"
            className="absolute bottom-[-2rem] left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 md:gap-2 mt-8"
          >
            {[...Array(maxIndex + 1)].map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentIndex(idx)}
                className={`h-2 sm:h-2.5 rounded-full transition-all duration-300 cursor-pointer ${
                  currentIndex === idx
                    ? 'bg-accent w-5 sm:w-6'
                    : 'bg-stone-300 dark:bg-white/20 hover:bg-stone-400 dark:hover:bg-white/40 w-2 sm:w-2.5'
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
