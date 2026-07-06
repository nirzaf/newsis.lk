import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import type { Product, ProductSize } from '../data/products';

export interface CartItem {
  product: Product;
  size: ProductSize | null;
  quantity: number;
}

interface CartContextType {
  items: CartItem[];
  addItem: (product: Product, size: ProductSize | null, quantity: number) => void;
  removeItem: (productId: string, sizeLabel: string | null) => void;
  updateQuantity: (productId: string, sizeLabel: string | null, quantity: number) => void;
  clearCart: () => void;
  isCartOpen: boolean;
  setIsCartOpen: (isOpen: boolean) => void;
  cartTotal: number;
  cartCount: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('newsis_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem('newsis_cart', JSON.stringify(items));
  }, [items]);

  const addItem = (product: Product, size: ProductSize | null, quantity: number) => {
    setItems(prev => {
      const existingItem = prev.find(
        item => item.product.id === product.id && ((item.size?.label ?? null) === (size?.label ?? null))
      );
      if (existingItem) {
        return prev.map(item =>
          item === existingItem
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prev, { product, size, quantity }];
    });
    setIsCartOpen(true);
  };

  const removeItem = (productId: string, sizeLabel: string | null) => {
    setItems(prev => prev.filter(item => 
      !(item.product.id === productId && (item.size?.label ?? null) === sizeLabel)
    ));
  };

  const updateQuantity = (productId: string, sizeLabel: string | null, quantity: number) => {
    if (quantity <= 0) {
      removeItem(productId, sizeLabel);
      return;
    }
    setItems(prev => prev.map(item =>
      (item.product.id === productId && (item.size?.label ?? null) === sizeLabel)
        ? { ...item, quantity }
        : item
    ));
  };

  const clearCart = () => setItems([]);

  const cartTotal = items.reduce((total, item) => {
    const price = item.size ? item.size.price : item.product.price;
    return total + (price * item.quantity);
  }, 0);

  const cartCount = items.reduce((count, item) => count + item.quantity, 0);

  return (
    <CartContext.Provider value={{
      items, addItem, removeItem, updateQuantity, clearCart,
      isCartOpen, setIsCartOpen, cartTotal, cartCount
    }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
