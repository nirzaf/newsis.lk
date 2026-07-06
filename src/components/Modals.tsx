import { useState } from 'react';
import { MapPin, Phone, Mail, Send, Loader2 } from 'lucide-react';
import Modal from './Modal';
import { faqs } from '../data/products';

interface ModalsProps {
  privacyOpen: boolean;
  contactOpen: boolean;
  faqOpen: boolean;
  onPrivacyClose: () => void;
  onContactClose: () => void;
  onFaqClose: () => void;
}

export default function Modals({ privacyOpen, contactOpen, faqOpen, onPrivacyClose, onContactClose, onFaqClose }: ModalsProps) {
  return (
    <>
      <Modal isOpen={privacyOpen} onClose={onPrivacyClose} title="Privacy Policy">
        <p className="text-accent text-xs font-semibold tracking-widest uppercase">Last Updated: July 2, 2026</p>
        <p className="text-base text-text">At Newsis, we respect your privacy.</p>
        <div>
          <h4 className="text-text font-medium text-base mb-3 font-serif">Information We Collect</h4>
          <ul className="list-disc pl-5 space-y-2">
            <li>Our website provides information about our products.</li>
            <li>We do not require account creation to browse.</li>
            <li>Contact information is voluntarily provided.</li>
          </ul>
        </div>
      </Modal>

      <Modal isOpen={contactOpen} onClose={onContactClose} title="Contact Us" maxWidth="max-w-xl">
        <ContactModalContent onClose={onContactClose} />
      </Modal>

      <Modal isOpen={faqOpen} onClose={onFaqClose} title="FAQ" maxWidth="max-w-4xl">
        {faqs.map((faq, i) => (
          <div key={i}>
            <h4 className="text-text font-semibold text-base mb-2 font-serif">{i + 1}. {faq.question}</h4>
            <p className="text-text-muted pl-6">{faq.answer}</p>
          </div>
        ))}
      </Modal>
    </>
  );
}

function ContactModalContent({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSending(true);
    setErrorMsg('');

    try {
      const response = await fetch("https://formsubmit.co/ajax/info@newsis.lk", {
        method: "POST",
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          message: message.trim(),
          _subject: "New Inquiry from Newsis Premium Skincare Web Portal"
        })
      });

      if (response.ok) {
        setIsSent(true);
        setName('');
        setEmail('');
        setMessage('');
      } else {
        throw new Error('Response not OK');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('There was an error sending your email. Please try again or use direct phone.');
    } finally {
      setIsSending(false);
    }
  };

  if (isSent) {
    return (
      <div className="text-center py-8 flex flex-col items-center justify-center">
        <div className="w-16 h-16 rounded-full bg-accent/10 flex items-center justify-center text-accent mb-4">
          <Send className="w-8 h-8" />
        </div>
        <h4 className="text-text font-serif font-bold text-xl mb-2">Message Sent!</h4>
        <p className="text-text-muted text-sm font-light max-w-sm leading-relaxed mb-6">
          Thank you! Your message has been sent directly to info@newsis.lk.
        </p>
        <button
          onClick={onClose}
          className="px-6 py-2.5 rounded-lg bg-accent text-bg text-xs font-bold tracking-widest uppercase hover:bg-text hover:text-bg transition-all duration-300 cursor-pointer"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left">
      <div>
        <h4 className="text-text font-medium text-base mb-2 font-serif flex items-center gap-2">
          <MapPin className="w-5 h-5 text-accent" /> Head Office
        </h4>
        <p className="text-text-muted pl-7 text-xs sm:text-sm leading-relaxed">
          NEWSIS CEYLON HERBAL (PVT) LTD <br /> 406/2 A, BATUGODA,<br /> KANDY, SRI LANKA
        </p>

        <h4 className="text-text font-medium text-base mb-2 mt-6 font-serif flex items-center gap-2">
          <Phone className="w-5 h-5 text-accent" /> Reach Out Directly
        </h4>
        <ul className="space-y-3 text-xs sm:text-sm text-text-muted pl-7">
          <li><a href="tel:+94767929085" className="hover:text-text transition-colors">Tel : +94 76 7929085</a></li>
          <li><a href="mailto:info@newsis.lk" className="hover:text-text transition-colors">Email : info@newsis.lk</a></li>
        </ul>
      </div>

      <div className="border-t md:border-t-0 md:border-l border-border pt-6 md:pt-0 md:pl-6">
        <h4 className="text-text font-medium text-base mb-4 font-serif flex items-center gap-2">
          <Mail className="w-5 h-5 text-accent" /> Send an Email
        </h4>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="contact-form-name" className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">Full Name</label>
            <input
              type="text"
              id="contact-form-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg-card border border-border rounded-lg outline-none text-text focus:border-accent transition-colors"
              placeholder="Your name"
            />
          </div>
          <div>
            <label htmlFor="contact-form-email" className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">Email Address</label>
            <input
              type="email"
              id="contact-form-email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg-card border border-border rounded-lg outline-none text-text focus:border-accent transition-colors"
              placeholder="Your email address"
            />
          </div>
          <div>
            <label htmlFor="contact-form-message" className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">Message</label>
            <textarea
              id="contact-form-message"
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-bg-card border border-border rounded-lg outline-none text-text focus:border-accent transition-colors resize-none"
              placeholder="How can we help you?"
            />
          </div>
          {errorMsg && (
            <p className="text-red-500 text-[11px] leading-tight mt-1">{errorMsg}</p>
          )}
          <button
            type="submit"
            disabled={isSending}
            className="gloss-highlight w-full py-2.5 rounded-lg bg-accent text-bg text-xs font-bold tracking-widest uppercase hover:bg-text hover:text-bg transition-all duration-300 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Sending...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Send Message</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

