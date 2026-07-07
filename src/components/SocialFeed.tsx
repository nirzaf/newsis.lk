import { useState } from 'react';
import { Instagram, X } from 'lucide-react';

const feedPosts = [
  {
    id: 1,
    image: '/assets/social_post_1.jpg',
    link: '#product-ice-cool-tonic',
    alt: 'Ice Cool Hair Tonic Instant Chill Charge',
  },
  {
    id: 2,
    image: '/assets/social_post_2.jpg',
    link: '#product-after-shave',
    alt: 'After Shave Arctic Liquid Defense',
  },
  {
    id: 3,
    image: '/assets/social_post_3.jpg',
    link: '#product-uluhal-tonic',
    alt: 'Uluhal Massage Tonic',
  },
  {
    id: 4,
    image: '/assets/social_post_4.jpg',
    link: '#product-shaving-gel-jupiter',
    alt: 'Shaving Gel Jupiter and Earth',
  },
  {
    id: 5,
    image: '/assets/social_post_5.jpg',
    link: '#product-hair-styling-wax',
    alt: 'Styling Partner Wax 04',
  },
];

export default function SocialFeed() {
  const [activePost, setActivePost] = useState<typeof feedPosts[0] | null>(null);

  return (
    <section className="py-24 bg-bg overflow-hidden border-t border-border-subtle">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-text mb-4">
            Join The Community
          </h2>
          <a 
            href="#" 
            className="inline-flex items-center gap-2 text-accent hover:text-accent-hover transition-colors font-medium text-lg tracking-wide group"
          >
            <Instagram className="w-5 h-5 transition-transform group-hover:scale-110" />
            @newsis.lk
          </a>
          <p className="mt-4 text-text-muted max-w-2xl mx-auto font-light leading-relaxed">
            Follow us on Instagram for the latest updates, grooming tips, and a closer look at our premium cosmetics designed for the modern gentleman.
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {feedPosts.map((post) => (
            <button 
              key={post.id} 
              onClick={(e) => {
                e.preventDefault();
                setActivePost(post);
              }}
              className="relative group block aspect-square rounded-2xl overflow-hidden cursor-pointer shadow-lg w-full h-full p-0 border-none bg-transparent"
            >
              <img 
                src={post.image} 
                alt={post.alt}
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                loading="lazy"
              />
              
              {/* Hover Overlay */}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors duration-300 flex items-center justify-center backdrop-blur-[2px] opacity-0 group-hover:opacity-100">
                <div className="text-white flex items-center gap-2 font-medium tracking-widest uppercase text-sm transform translate-y-4 group-hover:translate-y-0 transition-all duration-300">
                  <Instagram className="w-5 h-5" />
                  <span>View Post</span>
                </div>
              </div>
            </button>
          ))}
        </div>
        
        <div className="mt-12 text-center">
          <a 
            href="#"
            className="inline-block border border-accent text-accent hover:bg-accent hover:text-bg px-8 py-3 rounded-full text-sm font-bold uppercase tracking-widest transition-all duration-300 shadow-[0_4px_15px_rgba(0,0,0,0.05)] hover:shadow-[0_0_20px_rgba(0,180,216,0.4)]"
          >
            Follow Us
          </a>
        </div>

      </div>

      {/* Lightbox Modal */}
      {activePost && (
        <div 
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 sm:p-6 bg-black/95 backdrop-blur-md transition-opacity duration-300"
          role="dialog"
          aria-modal="true"
        >
          <div 
            className="absolute inset-0 cursor-pointer" 
            onClick={() => setActivePost(null)} 
          />
          <div className="relative max-w-xl w-full max-h-[85vh] flex flex-col items-center justify-center">
            <button 
              onClick={() => setActivePost(null)}
              className="absolute -top-14 right-0 text-white/70 hover:text-white transition-colors bg-white/5 hover:bg-white/10 rounded-full p-2.5 focus:outline-none cursor-pointer" 
              aria-label="Close Lightbox"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="w-full bg-stone-950 rounded-2xl overflow-hidden border border-white/10 shadow-2xl flex items-center justify-center aspect-square">
              <img 
                src={activePost.image} 
                alt={activePost.alt} 
                className="w-full h-full object-contain" 
              />
            </div>
            <h4 className="text-white font-serif text-lg md:text-xl mt-4 tracking-wide text-center">
              {activePost.alt}
            </h4>
          </div>
        </div>
      )}
    </section>
  );
}
