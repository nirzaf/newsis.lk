import { useState } from 'react';
import { MapPin, Phone, Mail, Send, MessageSquare } from 'lucide-react';

export default function Contact() {
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.name && formData.email && formData.message) {
      setSubmitted(true);
      setFormData({ name: '', email: '', message: '' });
    }
  };

  return (
    <section id="contact" className="py-24 bg-bg relative overflow-hidden transition-colors duration-300">
      {/* Subtle organic light blob background */}
      <div className="absolute top-[20%] right-[-10%] w-96 h-96 rounded-full bg-accent/5 blur-[120px] pointer-events-none" />
      
      <div className="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
        <div className="text-center mb-16">
          <span className="uppercase tracking-[0.3em] text-xs font-semibold text-accent mb-4 block">Get In Touch</span>
          <h2 className="text-3xl md:text-5xl font-serif font-bold text-text tracking-tight leading-tight">Contact Us</h2>
          <p className="text-text-muted mt-4 max-w-xl mx-auto font-light leading-relaxed">
            Have questions about our personal care range or orders? Send us a message or reach out directly.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          
          {/* Info Details Panel */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-8">
            <div className="liquid-glass p-8 rounded-3xl border border-border flex flex-col gap-8 h-full justify-center">
              
              <div className="flex gap-4 items-start">
                <div className="w-12 h-12 rounded-2xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
                  <MapPin className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-serif text-lg font-semibold text-text mb-2">Head Office</h4>
                  <p className="text-text-muted text-sm leading-relaxed font-light">
                    NEWSIS CEYLON HERBAL (PVT) LTD<br />
                    406/2 A, BATUGODA,<br />
                    KANDY, SRI LANKA
                  </p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="w-12 h-12 rounded-2xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
                  <Phone className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-serif text-lg font-semibold text-text mb-2">Call Us</h4>
                  <a href="tel:+94767929085" className="text-text-muted hover:text-accent text-sm transition-colors font-light">
                    +94 76 7929085
                  </a>
                  <p className="text-[10px] text-text-muted mt-1">Mon - Sat: 8:00 AM - 6:00 PM</p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="w-12 h-12 rounded-2xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-serif text-lg font-semibold text-text mb-2">Email</h4>
                  <a href="mailto:info@newsis.lk" className="text-text-muted hover:text-accent text-sm transition-colors font-light">
                    info@newsis.lk
                  </a>
                </div>
              </div>

              <div className="pt-4 border-t border-border flex flex-col sm:flex-row gap-4 items-center justify-between">
                <div>
                  <h5 className="text-xs font-bold uppercase tracking-wider text-text mb-1">WhatsApp Chat Support</h5>
                  <p className="text-[10px] text-text-muted font-light">Direct help on your mobile device</p>
                </div>
                <a 
                  href="https://wa.me/94767929085" 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="gloss-highlight w-full sm:w-auto text-center bg-accent hover:bg-accent-hover text-bg text-[10px] font-bold tracking-widest uppercase py-3 px-6 rounded-full transition-all duration-300 shadow-[0_0_15px_rgba(212,175,55,0.25)] shrink-0 cursor-pointer"
                >
                  Chat Support
                </a>
              </div>

            </div>
          </div>

          {/* Form Panel */}
          <div className="lg:col-span-7">
            <div className="liquid-glass p-8 sm:p-10 rounded-3xl border border-border h-full flex flex-col justify-center">
              
              {submitted ? (
                <div className="text-center py-12 flex flex-col items-center justify-center animate-fade-in">
                  <div className="w-16 h-16 rounded-full bg-accent/10 flex items-center justify-center text-accent mb-6">
                    <MessageSquare className="w-8 h-8" />
                  </div>
                  <h3 className="text-2xl font-serif font-bold text-text mb-3">Message Sent!</h3>
                  <p className="text-text-muted text-sm font-light max-w-sm leading-relaxed mb-6">
                    Thank you for reaching out. A personal care specialist from Newsis will review your request and get back to you shortly.
                  </p>
                  <button 
                    onClick={() => setSubmitted(false)}
                    className="text-xs font-bold text-accent uppercase tracking-widest hover:underline focus:outline-none cursor-pointer"
                  >
                    Send Another Message
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <label htmlFor="name" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-2">
                        Your Name
                      </label>
                      <input
                        type="text"
                        id="name"
                        required
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full bg-bg-secondary border border-border rounded-xl py-3.5 px-4 text-text text-sm focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all"
                        placeholder="John Doe"
                      />
                    </div>
                    <div>
                      <label htmlFor="email" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-2">
                        Email Address
                      </label>
                      <input
                        type="email"
                        id="email"
                        required
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full bg-bg-secondary border border-border rounded-xl py-3.5 px-4 text-text text-sm focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all"
                        placeholder="john@example.com"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="message" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-2">
                      Your Message
                    </label>
                    <textarea
                      id="message"
                      rows={5}
                      required
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      className="w-full bg-bg-secondary border border-border rounded-xl py-3.5 px-4 text-text text-sm focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all resize-none"
                      placeholder="Write your question or request details here..."
                    />
                  </div>

                  <button
                    type="submit"
                    className="gloss-highlight w-full py-4 bg-text text-bg hover:bg-accent hover:text-bg font-bold text-xs uppercase tracking-widest rounded-xl transition-all duration-300 flex items-center justify-center gap-2.5 shadow-[0_4px_15px_rgba(0,0,0,0.05)] cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Message
                  </button>
                </form>
              )}

            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
