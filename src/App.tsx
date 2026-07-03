import { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import CampaignSlider from './components/CampaignSlider';
import About from './components/About';
import ProductCatalog from './components/ProductCatalog';
import Philosophy from './components/Philosophy';
import Testimonials from './components/Testimonials';
import Contact from './components/Contact';
import Footer from './components/Footer';
import Modals from './components/Modals';
import FloatingWhatsApp from './components/FloatingWhatsApp';
import CartSidebar from './components/CartSidebar';
import GalleryPage from './components/GalleryPage';

export default function App() {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [view, setView] = useState<'home' | 'about' | 'gallery'>('home');

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash === '#about-page') {
        setView('about');
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (hash === '#gallery-page') {
        setView('gallery');
        window.scrollTo({ top: 0, behavior: 'instant' });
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
          <Contact />
        </>
      ) : view === 'about' ? (
        <About />
      ) : (
        <GalleryPage />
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
      <CartSidebar />
      <FloatingWhatsApp />
    </div>
  );
}
