import { useState, FormEvent } from 'react';
import { useCart } from '../context/CartContext';
import Modal from './Modal';
import { Send, FileEdit } from 'lucide-react';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function CheckoutModal({ isOpen, onClose, onSuccess }: CheckoutModalProps) {
  const { items, clearCart, setIsCartOpen } = useCart();
  const [name, setName] = useState('');
  const [phone1, setPhone1] = useState('');
  const [phone2, setPhone2] = useState('');
  const [address, setAddress] = useState('');

  const getNextSequentialOrderNumber = () => {
    const lastNum = localStorage.getItem('newsis_last_order_num');
    if (!lastNum) {
      return 1001;
    }
    const nextNum = parseInt(lastNum) + 1;
    return nextNum;
  };

  const commitOrderNumber = (number: number) => {
    localStorage.setItem('newsis_last_order_num', number.toString());
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;

    // 1. Generate order number
    const orderNumSeed = getNextSequentialOrderNumber();
    const serialOrderString = `NWS-${orderNumSeed}`;
    commitOrderNumber(orderNumSeed);

    // 2. Generate PDF using CDN loaded jsPDF
    const { jsPDF } = (window as any).jspdf;
    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4"
    });

    const currentDate = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    // Styling background
    doc.setFillColor(250, 249, 246);
    doc.rect(0, 0, 210, 297, "F");

    // Header Gold bar
    doc.setFillColor(212, 175, 55); 
    doc.rect(0, 0, 210, 15, "F");

    // Header Address Details
    doc.setTextColor(11, 11, 11);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(20);
    doc.text("NEWSIS CEYLON HERBAL (PVT) LTD", 15, 35);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.text("406/2 A, BATUGODA, KANDY, SRI LANKA", 15, 42);
    doc.text("Tel: +94 76 7929085  |  Email: info@newsis.lk", 15, 47);

    // Official Receipt Right aligned Header
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(212, 175, 55);
    doc.text("OFFICIAL RECEIPT", 145, 35);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.text(`Order Number: ${serialOrderString}`, 145, 42);
    doc.text(`Date: ${currentDate}`, 145, 47);

    // Separator line
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.5);
    doc.line(15, 53, 195, 53);

    // Shipping info
    doc.setTextColor(11, 11, 11);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(10);
    doc.text("SHIPPING / BILL TO:", 15, 62);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    doc.text(`Name: ${name}`, 15, 68);
    
    let phoneStr = `Contact: ${phone1}`;
    if (phone2) {
      phoneStr += ` / ${phone2}`;
    }
    doc.text(phoneStr, 15, 73);

    const splitAddress = doc.splitTextToSize(`Address: ${address}`, 100);
    const addressY = 78;
    splitAddress.forEach((line: string, index: number) => {
      doc.text(line, 15, addressY + (index * 4.5));
    });

    const tableYPosition = Math.max(98, addressY + (splitAddress.length * 4.5) + 6);

    // Table Header
    doc.setFillColor(11, 11, 11);
    doc.rect(15, tableYPosition, 180, 10, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9);
    doc.text("PRODUCT DETAILS", 18, tableYPosition + 6.5);
    doc.text("SIZE", 95, tableYPosition + 6.5);
    doc.text("QTY", 125, tableYPosition + 6.5);
    doc.text("UNIT PRICE", 145, tableYPosition + 6.5);
    doc.text("SUBTOTAL", 175, tableYPosition + 6.5);

    let startY = tableYPosition + 16;
    let finalSubtotal = 0;

    doc.setFont("Helvetica", "normal");
    doc.setTextColor(50, 50, 50);

    items.forEach(item => {
      const price = item.size ? item.size.price : item.product.price;
      const sizeLabel = item.size ? item.size.label : item.product.size;
      const subValue = price * item.quantity;
      finalSubtotal += subValue;

      const cleanName = item.product.name.replace(/[^\x00-\x7F]/g, "");
      const splitTitle = doc.splitTextToSize(cleanName, 72);

      const currentY = startY;
      splitTitle.forEach((line: string, index: number) => {
        doc.text(line, 18, currentY + (index * 4));
      });

      doc.text(sizeLabel, 95, startY);
      doc.text(item.quantity.toString(), 127, startY);
      doc.text(`LKR ${price.toFixed(2)}`, 145, startY);
      doc.text(`LKR ${subValue.toFixed(2)}`, 175, startY);

      const lineOffsetHeight = Math.max(8, (splitTitle.length * 4) + 4);

      doc.setDrawColor(240, 240, 240);
      doc.setLineWidth(0.3);
      doc.line(15, startY + lineOffsetHeight - 3, 195, startY + lineOffsetHeight - 3);

      startY += lineOffsetHeight;
    });

    startY += 5;
    doc.setFillColor(240, 240, 240);
    doc.rect(125, startY, 70, 20, "F");

    doc.setTextColor(11, 11, 11);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(10);
    doc.text("TOTAL DUE:", 129, startY + 12);
    doc.text(`LKR ${finalSubtotal.toFixed(2)}`, 157, startY + 12);

    doc.setFont("Helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    doc.text("Thank you for choosing Newsis Premium Personal Care.", 15, startY + 35);
    doc.text("Quality Care. Everyday Confidence.", 15, startY + 40);

    // Save document
    doc.save(`Newsis_Cosmetics_Receipt_${serialOrderString}.pdf`);

    // 3. Build WhatsApp message
    let orderItemsSummaryText = '';
    items.forEach(item => {
      const price = item.size ? item.size.price : item.product.price;
      const sizeLabel = item.size ? item.size.label : item.product.size;
      orderItemsSummaryText += `• ${item.product.name} (${sizeLabel}) x ${item.quantity} - LKR ${(price * item.quantity).toFixed(2)}\n`;
    });

    const waTemplate = `Hello Newsis Ceylon! I have placed an order with the following details:

📦 *ORDER SUMMARY:*
${orderItemsSummaryText}
👤 *CUSTOMER DETAILS:*
• *Name:* ${name}
• *Primary Phone:* ${phone1}${phone2 ? `\n• *Alternative Phone:* ${phone2}` : ''}
• *Delivery Address:* ${address}

🧾 *Order Number:* ${serialOrderString}
💰 *Total Amount:* LKR ${finalSubtotal.toFixed(2)}`;

    const whatsappUrl = `https://wa.me/94767929085?text=${encodeURIComponent(waTemplate)}`;

    // Reset details and clear cart
    setName('');
    setPhone1('');
    setPhone2('');
    setAddress('');
    clearCart();
    onClose();
    setIsCartOpen(false);

    // Show WhatsApp window after delay
    setTimeout(() => {
      window.open(whatsappUrl, '_blank');
    }, 1500);

    // Callback to let the application know it succeeded (to trigger a toast or message)
    onSuccess();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Delivery Details" maxWidth="max-w-lg">
      <div className="flex items-center gap-2 mb-4 p-2 bg-accent/5 rounded-xl border border-accent/15">
        <FileEdit className="text-accent w-5 h-5 shrink-0" />
        <p className="text-[11px] text-text-secondary leading-tight">
          Please fill in your delivery details below to compile your invoice and proceed with WhatsApp order placement.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 text-left">
        <div>
          <label htmlFor="checkout-name" className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
            Full Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            id="checkout-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-4 py-3 text-sm bg-bg-card border border-border rounded-xl outline-none text-text focus:border-accent transition-colors"
            placeholder="Enter your full name"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="checkout-phone1" className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
              Contact Number <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              id="checkout-phone1"
              required
              value={phone1}
              onChange={(e) => setPhone1(e.target.value)}
              className="w-full px-4 py-3 text-sm bg-bg-card border border-border rounded-xl outline-none text-text focus:border-accent transition-colors"
              placeholder="e.g. +94 7X XXX XXXX"
            />
          </div>
          <div>
            <label htmlFor="checkout-phone2" className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
              Alternative Contact <span className="text-text-muted/60">(Optional)</span>
            </label>
            <input
              type="tel"
              id="checkout-phone2"
              value={phone2}
              onChange={(e) => setPhone2(e.target.value)}
              className="w-full px-4 py-3 text-sm bg-bg-card border border-border rounded-xl outline-none text-text focus:border-accent transition-colors"
              placeholder="Optional second number"
            />
          </div>
        </div>

        <div>
          <label htmlFor="checkout-address" className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1">
            Delivery Address <span className="text-red-500">*</span>
          </label>
          <textarea
            id="checkout-address"
            required
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-4 py-3 text-sm bg-bg-card border border-border rounded-xl outline-none text-text focus:border-accent transition-colors resize-none"
            placeholder="Enter complete delivery address"
          />
        </div>

        <div className="pt-4 border-t border-border">
          <button
            type="submit"
            className="gloss-highlight w-full py-4 rounded-xl bg-accent text-bg text-xs font-bold tracking-widest uppercase hover:bg-text hover:text-bg transition-all duration-300 flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(212,175,55,0.2)]"
          >
            <Send className="w-4 h-4" />
            <span>Confirm & Open WhatsApp</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
