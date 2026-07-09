import { Link } from 'react-router-dom';

interface FooterProps {
  onContactClick: () => void;
  onFaqClick: () => void;
  onPrivacyClick: () => void;
}

export default function Footer({ onContactClick, onFaqClick, onPrivacyClick }: FooterProps) {
  return (
    <footer className="bg-bg-secondary pt-20 pb-10 border-t border-border relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
          <div>
            <img src="/assets/Newsis Logo white.png" alt="Newsis Logo" className="h-8 md:h-10 w-auto object-contain mb-6 brightness-0 dark:brightness-100" />
            <p className="text-text-muted max-w-sm mb-6">Elevating daily routines with precision-engineered cosmetics.</p>
            <div className="flex space-x-4">
              <a href="https://www.facebook.com/newsis.lk" target="_blank" rel="noopener noreferrer" className="w-9 h-9 rounded-full bg-bg-card border border-border flex items-center justify-center text-text-muted hover:text-accent hover:border-accent hover:bg-accent/10 transition-all duration-300">
                <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" /></svg>
              </a>
              <a href="https://www.instagram.com/newsis_/" target="_blank" rel="noopener noreferrer" className="w-9 h-9 rounded-full bg-bg-card border border-border flex items-center justify-center text-text-muted hover:text-accent hover:border-accent hover:bg-accent/10 transition-all duration-300">
                <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" x2="17.51" y1="6.5" y2="6.5" /></svg>
              </a>
              <a href="https://www.tiktok.com/@newsis.lk" target="_blank" rel="noopener noreferrer" className="w-9 h-9 rounded-full bg-bg-card border border-border flex items-center justify-center text-text-muted hover:text-accent hover:border-accent hover:bg-accent/10 transition-all duration-300">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.04-.1z" /></svg>
              </a>
              <a href="https://www.linkedin.com/company/104125420/admin/dashboard/" target="_blank" rel="noopener noreferrer" className="w-9 h-9 rounded-full bg-bg-card border border-border flex items-center justify-center text-text-muted hover:text-accent hover:border-accent hover:bg-accent/10 transition-all duration-300">
                <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" /><rect x="2" y="9" width="4" height="12" /><circle cx="4" cy="4" r="2" /></svg>
              </a>
            </div>
          </div>
          <div>
            <h4 className="text-text font-medium mb-6 tracking-wider uppercase text-xs">Explore</h4>
            <ul className="space-y-4 text-text-muted text-sm">
              <li><Link to="/#collection" className="hover:text-accent transition-colors">All Products</Link></li>
              <li><Link to="/gallery" className="hover:text-accent transition-colors">Gallery</Link></li>
              <li><Link to="/tips" className="hover:text-accent transition-colors">Tips</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-text font-medium mb-6 tracking-wider uppercase text-xs">Support</h4>
            <ul className="space-y-4 text-text-muted text-sm">
              <li><button onClick={onContactClick} className="hover:text-accent transition-colors cursor-pointer">Contact Us</button></li>
              <li><button onClick={onFaqClick} className="hover:text-accent transition-colors cursor-pointer">FAQ</button></li>
              <li><button onClick={onPrivacyClick} className="hover:text-accent transition-colors cursor-pointer">Privacy Policy</button></li>
            </ul>
          </div>
          <div>
            <h4 className="text-text font-medium mb-6 tracking-wider uppercase text-xs">Contact Info</h4>
            <ul className="space-y-4 text-text-muted text-sm">
              <li>
                <strong className="text-text font-medium block mb-1">NEWSIS CEYLON HERBAL (PVT)LTD</strong>
                406/2 A, BATUGODA,<br />KANDY, SRI LANKA
              </li>
              <li>Tel : <a href="tel:+94767929085" className="hover:text-accent transition-colors">+94 76 7929085</a></li>
              <li>Email : <a href="mailto:info@newsis.lk" className="hover:text-accent transition-colors">info@newsis.lk</a></li>
            </ul>
            <a href="https://wa.me/94767929085" target="_blank" rel="noopener noreferrer" className="gloss-highlight inline-flex items-center justify-center gap-2 mt-8 w-full bg-[#25D366] text-white px-5 py-3.5 rounded-xl hover:bg-[#20b858] transition-all duration-300 shadow-[0_0_15px_rgba(37,211,102,0.3)] hover:shadow-[0_0_25px_rgba(37,211,102,0.5)] hover:-translate-y-1 font-medium tracking-wide text-sm">
              <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a5.8 5.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" /></svg>
              Chat on WhatsApp
            </a>
          </div>
        </div>
        <div className="border-t border-border pt-8 flex flex-col md:flex-row justify-between items-center">
          <p className="text-text-muted text-xs tracking-wider uppercase">&copy; 2026 Newsis Cosmetics. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
