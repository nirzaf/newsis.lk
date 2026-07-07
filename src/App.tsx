import { useState, useEffect } from 'react';
import { CheckCircle } from 'lucide-react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import CampaignSlider from './components/CampaignSlider';
import About from './components/About';
import ProductCatalog from './components/ProductCatalog';
import Philosophy from './components/Philosophy';
import Testimonials from './components/Testimonials';
import SocialFeed from './components/SocialFeed';
import Contact from './components/Contact';
import Footer from './components/Footer';
import Modals from './components/Modals';
import FloatingWhatsApp from './components/FloatingWhatsApp';
import CartSidebar from './components/CartSidebar';
import GalleryPage from './components/GalleryPage';
import CheckoutModal from './components/CheckoutModal';
import ProductDetailPage from './components/ProductDetailPage';
import GroomingTips from './components/GroomingTips';

export default function App() {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [toast, setToast] = useState<{ title: string; message: string } | null>(null);
  const [view, setView] = useState<'home' | 'about' | 'gallery' | 'product' | 'tips'>('home');
  const [selectedProductId, setSelectedProductId] = useState<string>('');

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash === '#about-page') {
        setView('about');
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (hash === '#gallery-page') {
        setView('gallery');
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (hash === '#grooming-tips') {
        setView('tips');
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (hash.startsWith('#product-')) {
        const id = hash.replace('#product-', '');
        setSelectedProductId(id);
        setView('product');
      } else {
        setView('home');
        if (hash && hash !== '#home') {
          setTimeout(() => {
            const element = document.querySelector(hash);
            if (element) {
              element.scrollIntoView({ behavior: 'smooth' });
            }
          }, 100);
        }
      }
    };

    handleHashChange();
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const showToast = (title: string, message: string) => {
    setToast({ title, message });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  return (
    <div className="bg-bg text-text font-sans antialiased selection:bg-accent selection:text-bg">
      <Navbar onContactClick={() => setContactOpen(true)} />
      
      {view === 'home' ? (
        <>
          <Hero />
          <CampaignSlider />
          <ProductCatalog />
          <Philosophy />
          <Testimonials />
          <SocialFeed />
          <Contact />
        </>
      ) : view === 'about' ? (
        <About />
      ) : view === 'gallery' ? (
        <GalleryPage />
      ) : view === 'tips' ? (
        <GroomingTips />
      ) : (
        <ProductDetailPage productId={selectedProductId} />
      )}

      <Footer
        onContactClick={() => setContactOpen(true)}
        onFaqClick={() => setFaqOpen(true)}
        onPrivacyClick={() => setPrivacyOpen(true)}
      />
      <Modals
        privacyOpen={privacyOpen}
        contactOpen={contactOpen}
        faqOpen={faqOpen}
        onPrivacyClose={() => setPrivacyOpen(false)}
        onContactClose={() => setContactOpen(false)}
        onFaqClose={() => setFaqOpen(false)}
      />
      
      <CartSidebar onCheckoutClick={() => setCheckoutOpen(true)} />
      
      <CheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={() => showToast("Receipt Generated", "Downloaded locally! Redirecting to WhatsApp...")}
      />

      <FloatingWhatsApp />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[160] flex items-center gap-3 bg-bg-card border border-border px-5 py-4 rounded-xl shadow-2xl transition-all animate-fade-in max-w-sm text-left">
          <div className="bg-accent/15 p-2 rounded-lg text-accent shrink-0">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div>
            <h5 className="font-serif text-sm font-semibold text-text">{toast.title}</h5>
            <p className="text-xs text-text-muted mt-1 font-light leading-relaxed">{toast.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}
