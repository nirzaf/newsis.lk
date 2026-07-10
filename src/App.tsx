import { useState, useEffect } from 'react';
import { CheckCircle } from 'lucide-react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { setMetaDescription, setCanonicalUrl } from './lib/meta';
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

function Home() {
  useEffect(() => {
    document.title = 'Newsis | Premium Skincare & Cosmetics';
    setMetaDescription(
      'Newsis offers premium Sri Lankan-made personal care and grooming products — shaving gels, hair tonics, skin care, and wellness essentials for everyday confidence.'
    );
  }, []);

  return (
    <>
      <Hero />
      <CampaignSlider />
      <ProductCatalog />
      <Philosophy />
      <Testimonials />
      <SocialFeed />
      <Contact />
    </>
  );
}

function ScrollManager() {
  const location = useLocation();

  useEffect(() => {
    setCanonicalUrl(location.pathname);
    if (location.hash) {
      const el = document.querySelector(location.hash);
      if (el) {
        const id = window.setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth' });
        }, 50);
        return () => window.clearTimeout(id);
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location]);

  return null;
}

export default function App() {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [toast, setToast] = useState<{ title: string; message: string } | null>(null);

  const showToast = (title: string, message: string) => {
    setToast({ title, message });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  return (
    <div className="bg-bg text-text font-sans antialiased selection:bg-accent selection:text-bg">
      <ScrollManager />
      <Navbar onContactClick={() => setContactOpen(true)} />

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/tips" element={<GroomingTips />} />
        <Route path="/product/:id" element={<ProductDetailPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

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
