import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { X, Eye } from 'lucide-react';
import { setMetaDescription } from '../lib/meta';

interface GalleryItem {
  image: string;
  title: string;
  category: string;
  span?: boolean;
  isSquare?: boolean;
}

const galleryItems: GalleryItem[] = [
  {
    image: '/assets/banners/After Shave Banner 1.jpg',
    title: 'After Shave Arctic Freshness',
    category: 'New Release',
  },
  {
    image: '/assets/banners/Bayrum Banner 1.jpg',
    title: 'Bayrum Hair Massage Tonic',
    category: 'Signature Series',
  },
  {
    image: '/assets/banners/Newsis Ice Cool Banner.jpg',
    title: 'Ice Cool Hair Massage Tonic',
    category: 'Ice Cool Therapy',
  },
  {
    image: '/assets/banners/Rose Tonic Banner 1.jpg',
    title: 'Rose Hair Massage Tonic',
    category: 'Rose Formulation',
  },
  {
    image: '/assets/banners/Shaving Gel Banner 1.jpg',
    title: 'Newsis Shaving Gel Range',
    category: 'Grooming Essentials',
  },
  {
    image: '/assets/banners/Tonico Hair Tonic 1.jpg',
    title: 'Tonico Hair Massage Tonic',
    category: 'Active Wellness',
  },
  {
    image: '/assets/banners/Uluhal Banner 1.jpg',
    title: 'Uluhal Massage Hair Tonic',
    category: 'Herbal Heritage',
    span: true,
  },
];

const socialItems: GalleryItem[] = [
  {
    image: '/assets/social_post_1.jpg',
    title: 'Ice Cool Hair Tonic Instant Chill Charge',
    category: 'Social Highlight',
    isSquare: true,
  },
  {
    image: '/assets/social_post_2.jpg',
    title: 'After Shave Arctic Liquid Defense',
    category: 'Social Highlight',
    isSquare: true,
  },
  {
    image: '/assets/social_post_3.jpg',
    title: 'Uluhal Massage Tonic',
    category: 'Social Highlight',
    isSquare: true,
  },
  {
    image: '/assets/social_post_4.jpg',
    title: 'Shaving Gel Jupiter and Earth',
    category: 'Social Highlight',
    isSquare: true,
  },
  {
    image: '/assets/social_post_5.jpg',
    title: 'Styling Partner Wax 04',
    category: 'Social Highlight',
    isSquare: true,
  },
];

export default function GalleryPage() {
  const [activeItem, setActiveItem] = useState<GalleryItem | null>(null);

  useEffect(() => {
    document.title = 'Gallery | Newsis';
    setMetaDescription(
      'Explore the Newsis product gallery — premium Sri Lankan-made grooming, hair care, and skincare essentials captured in detail.'
    );
  }, []);

  useEffect(() => {
    document.title = 'Gallery | Newsis - Premium Skincare & Cosmetics';
  }, []);

  return (
    <div id="gallery-view" className="transition-opacity duration-300">
      {/* Gallery Header Banner */}
      <section className="relative min-h-[35vh] pt-32 pb-16 flex items-center justify-center overflow-hidden bg-bg-secondary border-b border-border-subtle transition-colors duration-300">
        <div className="absolute inset-0 z-0">
          <img 
            src="/assets/Newsis Banner.jpg" 
            alt="Skincare Backdrop" 
            className="w-full h-full object-cover opacity-[0.06] dark:opacity-20 scale-105" 
          />
        </div>
        <div className="relative z-10 text-center px-4 max-w-4xl mx-auto">
          <span className="uppercase tracking-[0.4em] text-[10px] sm:text-xs font-semibold text-accent mb-3 block">Visual campaigns & releases</span>
          <h1 className="text-4xl sm:text-5xl md:text-6xl font-serif font-bold text-text leading-tight">Newsis Brand Gallery</h1>
        </div>
      </section>

      {/* Gallery Catalog Grid Section */}
      <section className="py-20 bg-bg transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="text-center mb-16 max-w-2xl mx-auto">
            <p className="text-text-muted font-light text-base leading-relaxed">
              Step into the visual world of Newsis. Explore our high-definition poster collections, official brand promotions, and specific release campaigns in one curated space. Click any banner to launch full-screen zoom mode.
            </p>
          </div>

          {/* Grid Layout */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-10">
            {galleryItems.map((item, idx) => (
              <div
                key={idx}
                onClick={() => setActiveItem(item)}
                className={`group relative cursor-pointer overflow-hidden rounded-2xl border border-border shadow-lg bg-black aspect-[3/1] transition-all duration-500 hover:scale-[1.015] ${
                  item.span ? 'md:col-span-2 max-w-4xl mx-auto w-full' : ''
                }`}
              >
                <img 
                  src={item.image} 
                  alt={item.title} 
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" 
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-6">
                  <div className="flex justify-between items-end w-full">
                    <div>
                      <span className="text-accent text-[10px] uppercase tracking-widest font-bold block mb-1">{item.category}</span>
                      <h3 className="text-white font-serif text-lg md:text-xl">{item.title}</h3>
                    </div>
                    <div className="bg-white/10 p-2 rounded-full border border-white/20 text-white translate-y-2 group-hover:translate-y-0 transition-transform duration-300">
                      <Eye className="w-4 h-4" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-24 mb-12 text-center">
            <h2 className="text-3xl font-serif font-bold text-text">Social Highlights</h2>
            <p className="text-text-muted font-light mt-4">Aesthetic 1:1 posts straight from our community feed.</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6">
            {socialItems.map((item, idx) => (
              <div
                key={`social-${idx}`}
                onClick={() => setActiveItem(item)}
                className="group relative cursor-pointer overflow-hidden rounded-2xl border border-border shadow-lg bg-black aspect-square transition-all duration-500 hover:scale-105"
              >
                <img 
                  src={item.image} 
                  alt={item.title} 
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" 
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-4">
                  <div className="flex justify-between items-end w-full">
                    <div>
                      <span className="text-accent text-[9px] uppercase tracking-widest font-bold block mb-1">{item.category}</span>
                      <h3 className="text-white font-serif text-sm leading-tight">{item.title}</h3>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-20 text-center">
              <Link 
                to="/#collection" 
                className="gloss-highlight inline-flex items-center justify-center px-10 py-5 text-sm font-bold tracking-widest text-bg uppercase transition-all duration-500 bg-accent rounded-full hover:bg-text hover:shadow-[0_0_20px_rgba(255,255,255,0.4)] hover:-translate-y-1"
              >
                View Products Catalog
              </Link>
          </div>
        </div>
      </section>

      {/* Lightbox Modal */}
      {activeItem && (
        <div 
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 sm:p-6 bg-black/95 backdrop-blur-md transition-opacity duration-300"
          role="dialog"
          aria-modal="true"
        >
          <div 
            className="absolute inset-0 cursor-pointer" 
            onClick={() => setActiveItem(null)} 
          />
          <div className="relative max-w-5xl w-full max-h-[85vh] flex flex-col items-center justify-center">
            <button 
              onClick={() => setActiveItem(null)}
              className="absolute -top-14 right-0 text-white/70 hover:text-white transition-colors bg-white/5 hover:bg-white/10 rounded-full p-2.5 focus:outline-none cursor-pointer" 
              aria-label="Close Lightbox"
            >
              <X className="w-6 h-6" />
            </button>
            <div className={`w-full bg-stone-950 rounded-2xl overflow-hidden border border-white/10 shadow-2xl flex items-center justify-center ${activeItem.isSquare ? 'aspect-square max-w-2xl mx-auto' : 'aspect-square md:aspect-[3/1]'}`}>
              <img 
                src={activeItem.image} 
                alt={activeItem.title} 
                className="w-full h-full object-contain" 
              />
            </div>
            <h4 className="text-white font-serif text-lg md:text-xl mt-4 tracking-wide text-center">
              {activeItem.title}
            </h4>
          </div>
        </div>
      )}
    </div>
  );
}
