import { useState } from 'react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import About from './components/About';
import ProductCatalog from './components/ProductCatalog';
import Philosophy from './components/Philosophy';
import Testimonials from './components/Testimonials';
import Footer from './components/Footer';
import Modals from './components/Modals';

export default function App() {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);

  return (
    <div className="bg-newsis-900 text-newsis-50 font-sans antialiased selection:bg-newsis-accent selection:text-newsis-900">
      <Navbar onContactClick={() => setContactOpen(true)} />
      <Hero />
      <About />
      <ProductCatalog />
      <Philosophy />
      <Testimonials />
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
    </div>
  );
}
