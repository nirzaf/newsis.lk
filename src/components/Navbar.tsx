import { useState, useEffect } from 'react';
import { Menu, Sun, Moon, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';

interface NavbarProps {
  onContactClick: () => void;
}

export default function Navbar({ onContactClick }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { dark, toggle } = useTheme();
  const { cartCount, setIsCartOpen } = useCart();

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = [
    { label: 'Home', to: '/' },
    { label: 'About Us', to: '/about' },
    { label: 'Shop', to: '/#collection' },
    { label: 'Gallery', to: '/gallery' },
    { label: 'Tips', to: '/tips' },
    { label: 'Our Philosophy', to: '/#philosophy' },
  ];

  return (
    <nav className={`fixed w-full z-50 top-0 transition-all duration-500 backdrop-blur-xl border-b border-border ${scrolled ? (dark ? 'bg-bg/90 shadow-2xl' : 'bg-bg/90 shadow-lg') : 'bg-bg/60'}`}>
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          <div className="flex-shrink-0 flex items-center">
            <Link to="/" aria-label="Newsis Home">
              {dark ? (
                <img src="/assets/Newsis Logo white.png" alt="Newsis Logo" className="h-8 md:h-10 w-auto object-contain" />
              ) : (
                <img src="/assets/Newsis Logo white.png" alt="Newsis Logo" className="h-8 md:h-10 w-auto object-contain brightness-0" />
              )}
            </Link>
          </div>
          <div className="hidden md:block">
            <div className="ml-10 flex items-baseline space-x-1 py-1 px-1 rounded-full border border-border-subtle bg-bg-card backdrop-blur-md text-sm font-medium tracking-wide">
              {navLinks.map((link) => (
                <Link key={link.to} to={link.to} className="px-5 py-2 rounded-full hover:bg-accent/10 hover:text-accent transition-all duration-300">
                  {link.label}
                </Link>
              ))}
              <button onClick={onContactClick} className="px-5 py-2 rounded-full border border-accent/20 bg-accent/5 hover:bg-accent hover:text-bg text-accent font-medium transition-all duration-300 cursor-pointer">
                Contact
              </button>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => setIsCartOpen(true)} className="relative p-2.5 text-text-secondary hover:text-accent rounded-full bg-bg-card border border-border-subtle backdrop-blur-md transition-all focus:outline-none">
              <ShoppingBag className="w-5 h-5" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-accent text-bg text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
            <button onClick={toggle} className="p-2.5 text-text-secondary hover:text-accent rounded-full bg-bg-card border border-border-subtle backdrop-blur-md transition-all focus:outline-none">
              {dark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button onClick={() => setMobileOpen(!mobileOpen)} className="md:hidden p-2.5 text-text-secondary hover:text-text rounded-full bg-bg-card border border-border-subtle backdrop-blur-md transition-all focus:outline-none">
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
          {mobileOpen && (
        <div className="md:hidden bg-bg/95 border-b border-border px-6 py-5 space-y-3 backdrop-blur-xl">
          {navLinks.map((link) => (
            <Link key={link.to} to={link.to} onClick={() => setMobileOpen(false)} className="block text-sm font-medium text-text-secondary hover:text-accent transition-colors">
              {link.label}
            </Link>
          ))}
          <button onClick={() => { setMobileOpen(false); onContactClick(); }} className="block w-full text-left text-sm font-medium text-accent border border-accent/25 bg-accent/5 hover:bg-accent hover:text-bg px-4 py-2 rounded-xl transition-all cursor-pointer">
            Contact Us
          </button>
        </div>
      )}
    </nav>
  );
}
