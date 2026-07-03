import { useState } from 'react';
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

export default function App() {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);

  return (
    <div className="bg-bg text-text font-sans antialiased selection:bg-accent selection:text-bg">
      <Navbar onContactClick={() => setContactOpen(true)} />
      <Hero />
      <CampaignSlider />
      <About />
      <ProductCatalog />
      <Philosophy />
      <Testimonials />
      <Contact />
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
