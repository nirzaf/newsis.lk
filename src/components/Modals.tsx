import { MapPin, Phone, Mail } from 'lucide-react';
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
        <p className="text-newsis-accent text-xs font-semibold tracking-widest uppercase">Last Updated: July 2, 2026</p>
        <p className="text-base text-gray-200">At Newsis, we respect your privacy.</p>
        <div>
          <h4 className="text-white font-medium text-base mb-3 font-serif">Information We Collect</h4>
          <ul className="list-disc pl-5 space-y-2">
            <li>Our website provides information about our products.</li>
            <li>We do not require account creation to browse.</li>
            <li>Contact information is voluntarily provided.</li>
          </ul>
        </div>
      </Modal>

      <Modal isOpen={contactOpen} onClose={onContactClose} title="Contact Us" maxWidth="max-w-md">
        <div>
          <h4 className="text-white font-medium text-base mb-2 font-serif flex items-center gap-2">
            <MapPin className="w-5 h-5 text-newsis-accent" /> Head Office
          </h4>
          <p className="text-gray-400 pl-7 text-base leading-relaxed">
            NEWSIS CEYLON HERBAL (PVT) LTD<br />406/2 A, BATUGODA,<br />KANDY, SRI LANKA
          </p>
        </div>
        <div>
          <h4 className="text-white font-medium text-base mb-3 font-serif">Reach Out Directly</h4>
          <ul className="space-y-4 text-base text-gray-400">
            <li className="flex items-center gap-3">
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10"><Phone className="w-5 h-5 text-newsis-accent" /></div>
              <a href="tel:+94767929085" className="hover:text-white transition-colors">Tel : +94 76 7929085</a>
            </li>
            <li className="flex items-center gap-3">
              <div className="bg-white/5 p-2.5 rounded-xl border border-white/10"><Mail className="w-5 h-5 text-newsis-accent" /></div>
              <a href="mailto:info@newsis.lk" className="hover:text-white transition-colors">Email : info@newsis.lk</a>
            </li>
          </ul>
        </div>
      </Modal>

      <Modal isOpen={faqOpen} onClose={onFaqClose} title="FAQ" maxWidth="max-w-4xl">
        {faqs.map((faq, i) => (
          <div key={i}>
            <h4 className="text-white font-semibold text-base mb-2 font-serif">{i + 1}. {faq.question}</h4>
            <p className="text-gray-400 pl-6">{faq.answer}</p>
          </div>
        ))}
      </Modal>
    </>
  );
}
