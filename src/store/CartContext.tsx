import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { CartLine } from '../lib/db';

interface CartState {
  lines: CartLine[];
  addLine: (line: CartLine) => void;
  setLineQuantity: (productId: number, quantity: number) => void;
  removeLine: (productId: number) => void;
  clearCart: () => void;
  setImeis: (productId: number, imeis: string[]) => void;
  cartCount: number;
}

const CartContext = createContext<CartState | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);

  const cartCount = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  const addLine = useCallback((line: CartLine) => {
    setLines((cur) => {
      const existing = cur.find((l) => l.productId === line.productId);
      if (existing) {
        return cur.map((l) => l.productId === line.productId ? { ...l, quantity: l.quantity + line.quantity } : l);
      }
      return [...cur, line];
    });
  }, []);

  const setLineQuantity = useCallback((productId: number, quantity: number) => {
    setLines((cur) => cur.map((l) => l.productId === productId ? { ...l, quantity } : l));
  }, []);

  const removeLine = useCallback((productId: number) => {
    setLines((cur) => cur.filter((l) => l.productId !== productId));
  }, []);

  const clearCart = useCallback(() => setLines([]), []);

  const setImeis = useCallback((productId: number, imeis: string[]) => {
    setLines((cur) => cur.map((l) => l.productId === productId ? { ...l, imeis } : l));
  }, []);

  const value = useMemo(() => ({ lines, addLine, setLineQuantity, removeLine, clearCart, setImeis, cartCount }), [lines, cartCount, addLine, setLineQuantity, removeLine, clearCart, setImeis]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
