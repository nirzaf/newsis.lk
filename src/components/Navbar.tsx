import { useState, useEffect } from 'react';
import { Menu } from 'lucide-react';

interface NavbarProps {
  onContactClick: () => void;
}

export default function Navbar({ onContactClick }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = [
    { label: 'Home', href: '#' },
    { label: 'About Us', href: '#about' },
    { label: 'Shop', href: '#collection' },
    { label: 'Our Philosophy', href: '#philosophy' },
  ];

  return (
    <nav className={`fixed w-full z-50 top-0 transition-all duration-500 backdrop-blur-xl border-b border-white/5 ${scrolled ? 'bg-newsis-900/90 shadow-2xl' : 'bg-newsis-900/60'}`}>
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          <div className="flex-shrink-0 flex items-center">
            <img src="/assets/Newsis Logo white.png" alt="Newsis Logo" className="h-8 md:h-10 w-auto object-contain" />
          </div>
          <div className="hidden md:block">
            <div className="ml-10 flex items-baseline space-x-1 py-1 px-1 rounded-full border border-white/5 bg-white/5 backdrop-blur-md text-sm font-medium tracking-wide">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} className="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">
                  {link.label}
                </a>
              ))}
              <button onClick={onContactClick} className="px-5 py-2 rounded-full hover:bg-white/5 hover:text-newsis-accent transition-all duration-300">
                Contact
              </button>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={() => setMobileOpen(!mobileOpen)} className="md:hidden p-2.5 text-gray-300 hover:text-white rounded-full bg-white/5 border border-white/10 backdrop-blur-md transition-all focus:outline-none">
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
      {mobileOpen && (
        <div className="md:hidden bg-newsis-900/95 border-b border-white/10 px-6 py-5 space-y-3 backdrop-blur-xl">
          {navLinks.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setMobileOpen(false)} className="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors">
              {link.label}
            </a>
          ))}
          <button onClick={() => { setMobileOpen(false); onContactClick(); }} className="block text-sm font-medium text-gray-300 hover:text-newsis-accent transition-colors">
            Contact
          </button>
        </div>
      )}
    </nav>
  );
}
