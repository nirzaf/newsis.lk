import { useState } from 'react';
import { Instagram, X, Facebook, Linkedin } from 'lucide-react';

const feedPosts = [
  {
    id: 1,
    image: '/assets/social_post_1.jpg',
    link: '/product/ice-cool',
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
    link: '/product/uluhal',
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
    link: '/product/hair-wax',
    alt: 'Styling Partner Wax 04',
  },
];

export default function SocialFeed() {
  const [activePost, setActivePost] = useState<typeof feedPosts[0] | null>(null);
  const [socialModalOpen, setSocialModalOpen] = useState(false);

  return (
    <section className="py-24 bg-bg overflow-hidden border-t border-border-subtle">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-text mb-4">
            Join The Community
          </h2>
            <a 
              href="https://www.instagram.com/newsis_/" 
              target="_blank" 
              rel="noopener noreferrer"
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
          <button 
            onClick={() => setSocialModalOpen(true)}
            className="inline-block border border-accent text-accent hover:bg-accent hover:text-bg px-8 py-3 rounded-full text-sm font-bold uppercase tracking-widest transition-all duration-300 shadow-[0_4px_15px_rgba(0,0,0,0.05)] hover:shadow-[0_0_20px_rgba(0,180,216,0.4)]"
          >
            Follow Us
          </button>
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

      {/* Social Links Modal */}
      {socialModalOpen && (
        <div 
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm transition-opacity duration-300"
          role="dialog"
          aria-modal="true"
        >
          <div 
            className="absolute inset-0 cursor-pointer" 
            onClick={() => setSocialModalOpen(false)} 
          />
          <div className="relative bg-bg-card border border-border w-full max-w-sm rounded-3xl p-8 shadow-2xl z-10 animate-fade-in-up">
            <button 
              onClick={() => setSocialModalOpen(false)}
              className="absolute top-6 right-6 text-text-muted hover:text-text transition-colors p-1" 
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
            
            <div className="text-center mb-8">
              <h3 className="text-2xl font-serif font-bold text-text mb-2">Connect With Us</h3>
              <p className="text-text-muted text-sm">Join the Newsis community across our official channels.</p>
            </div>
            
            <div className="space-y-4">
              <a href="https://www.instagram.com/newsis_/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 p-4 rounded-xl border border-border hover:border-accent hover:bg-accent/5 transition-all group">
                <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-500 flex items-center justify-center text-white shrink-0 group-hover:scale-110 transition-transform">
                  <Instagram className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-text font-semibold">Instagram</h4>
                  <p className="text-text-muted text-xs text-left">@newsis_</p>
                </div>
              </a>
              
              <a href="https://www.facebook.com/newsis.lk" target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 p-4 rounded-xl border border-border hover:border-accent hover:bg-accent/5 transition-all group">
                <div className="w-12 h-12 rounded-full bg-[#1877F2] flex items-center justify-center text-white shrink-0 group-hover:scale-110 transition-transform">
                  <Facebook className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-text font-semibold">Facebook</h4>
                  <p className="text-text-muted text-xs text-left">Newsis Cosmetics</p>
                </div>
              </a>
              
              <a href="https://www.tiktok.com/@newsis.lk" target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 p-4 rounded-xl border border-border hover:border-accent hover:bg-accent/5 transition-all group">
                <div className="w-12 h-12 rounded-full bg-black flex items-center justify-center text-white shrink-0 group-hover:scale-110 transition-transform">
                  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.04-.1z" /></svg>
                </div>
                <div>
                  <h4 className="text-text font-semibold">TikTok</h4>
                  <p className="text-text-muted text-xs text-left">@newsis.lk</p>
                </div>
              </a>
              
              <a href="https://www.linkedin.com/company/104125420/admin/dashboard/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 p-4 rounded-xl border border-border hover:border-accent hover:bg-accent/5 transition-all group">
                <div className="w-12 h-12 rounded-full bg-[#0077B5] flex items-center justify-center text-white shrink-0 group-hover:scale-110 transition-transform">
                  <Linkedin className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-text font-semibold">LinkedIn</h4>
                  <p className="text-text-muted text-xs text-left">Newsis</p>
                </div>
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
