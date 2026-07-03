import { X, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useCart } from '../context/CartContext';

export default function CartSidebar() {
  const { items, isCartOpen, setIsCartOpen, updateQuantity, removeItem, cartTotal } = useCart();

  const handleCheckout = () => {
    if (items.length === 0) return;
    
    // Build WhatsApp message
    let message = "Hello, I would like to place an order:\n\n";
    items.forEach(item => {
      message += `- ${item.product.name} ${item.size ? `(${item.size.label})` : ''} x${item.quantity}\n`;
    });
    message += `\nTotal: LKR ${cartTotal.toFixed(2)}`;
    
    const whatsappUrl = `https://wa.me/94767929085?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
  };

  if (!isCartOpen) return null;

  return (
    <>
      <div 
        className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 transition-opacity"
        onClick={() => setIsCartOpen(false)}
      />
      <div className="fixed right-0 top-0 h-full w-full max-w-md bg-bg border-l border-border shadow-2xl z-50 flex flex-col transform transition-transform duration-300">
        <div className="flex items-center justify-between p-6 border-b border-border-subtle">
          <h2 className="text-2xl font-serif font-bold text-text flex items-center gap-2">
            <ShoppingBag className="w-6 h-6" /> Your Cart
          </h2>
          <button 
            onClick={() => setIsCartOpen(false)}
            className="p-2 hover:bg-bg-secondary rounded-full text-text-muted hover:text-text transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-text-muted space-y-4">
              <ShoppingBag className="w-16 h-16 opacity-20" />
              <p>Your cart is empty</p>
              <button 
                onClick={() => setIsCartOpen(false)}
                className="mt-4 px-6 py-2 text-sm uppercase tracking-widest border border-border rounded-full hover:border-accent hover:text-accent transition-all"
              >
                Continue Shopping
              </button>
            </div>
          ) : (
            items.map((item, index) => {
              const price = item.size ? item.size.price : item.product.price;
              const image = item.size ? item.size.image : item.product.image;
              
              return (
                <div key={`${item.product.id}-${item.size?.label || 'default'}-${index}`} className="flex gap-4 p-4 rounded-2xl bg-bg-card border border-border-subtle">
                  <div className="w-20 h-24 rounded-lg overflow-hidden flex-shrink-0 bg-bg-secondary">
                    <img src={image} alt={item.product.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="text-sm font-semibold text-text line-clamp-2">{item.product.name}</h3>
                        <button 
                          onClick={() => removeItem(item.product.id, item.size?.label || null)}
                          className="text-text-muted hover:text-red-500 transition-colors p-1 cursor-pointer flex-shrink-0"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {item.size && <p className="text-xs text-text-muted mt-1">{item.size.label}</p>}
                    </div>
                    <div className="flex items-center justify-between mt-4">
                      <div className="flex items-center gap-3 bg-bg-secondary rounded-full px-2 py-1 border border-border">
                        <button 
                          onClick={() => updateQuantity(item.product.id, item.size?.label || null, item.quantity - 1)}
                          className="p-1 hover:text-accent transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-medium w-4 text-center">{item.quantity}</span>
                        <button 
                          onClick={() => updateQuantity(item.product.id, item.size?.label || null, item.quantity + 1)}
                          className="p-1 hover:text-accent transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-medium text-text">LKR {(price * item.quantity).toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="p-6 border-t border-border bg-bg-card">
            <div className="flex justify-between items-center mb-6">
              <span className="text-text-muted">Subtotal</span>
              <span className="text-xl font-bold text-text">LKR {cartTotal.toFixed(2)}</span>
            </div>
            <button 
              onClick={handleCheckout}
              className="w-full py-4 text-sm font-bold tracking-widest text-bg uppercase transition-all duration-300 bg-accent rounded-xl hover:bg-text hover:shadow-[0_0_15px_rgba(255,255,255,0.3)]"
            >
              Checkout via WhatsApp
            </button>
          </div>
        )}
      </div>
    </>
  );
}
