import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  maxWidth?: string;
}

export default function Modal({ isOpen, onClose, title, children, maxWidth = 'max-w-3xl' }: ModalProps) {
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
      <div className="absolute inset-0 bg-text/30 dark:bg-black/80 backdrop-blur-sm cursor-pointer" onClick={onClose} />
      <div className={`relative liquid-glass border border-border rounded-2xl shadow-2xl w-full ${maxWidth} max-h-[85vh] flex flex-col`}>
        <div className="flex items-center justify-between p-6 border-b border-border">
          <h3 className="text-2xl font-serif text-text">{title}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-text transition-colors bg-bg-card hover:bg-accent/10 rounded-full p-2">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto text-text-secondary space-y-6 text-sm leading-relaxed font-light">
          {children}
        </div>
      </div>
    </div>
  );
}
