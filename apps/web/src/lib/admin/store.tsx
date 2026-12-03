'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, orderErrorMessage } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import type { AdminOrder, AdminProduct, OrderStatus } from './types';

/*
 * Admin data, loaded from and saved to the shop's database through the API. Only signed-in admins ever
 * get here (see AdminGate). There is no demo or offline data: if the API can't be reached, the admin says so.
 */

interface AdminData {
  products: AdminProduct[];
  orders: AdminOrder[];
}

/** Mutations resolve to an error message to show, or null on success. */
interface AdminState extends AdminData {
  ready: boolean;
  /** Why the data could not be loaded, if it could not. */
  loadError: string | null;
  reload: () => void;
  setOrderStatus: (number: string, status: OrderStatus, note?: string) => Promise<string | null>;
  saveProduct: (product: AdminProduct, originalSlug?: string) => Promise<string | null>;
  deleteProduct: (slug: string) => Promise<string | null>;
}

const AdminContext = createContext<AdminState | null>(null);

const MAX_ORDERS = 500;

export function AdminProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const token = session?.access_token;
  const [data, setData] = useState<AdminData>({ products: [], orders: [] });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  // Load products and the most recent orders from the shop. and the most recent orders from the shop.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const products = await api<AdminProduct[]>('/admin/products', { token });
        const orders: AdminOrder[] = [];
        for (let offset = 0; offset < MAX_ORDERS; offset += 100) {
          const page = await api<{ total: number; orders: AdminOrder[] }>(`/admin/orders?limit=100&offset=${offset}`, { token });
          orders.push(...page.orders);
          if (orders.length >= page.total || page.orders.length === 0) break;
        }
        if (cancelled) return;
        setData({ products, orders });
        setLoadError(null);
      } catch (e) {
        if (!cancelled) setLoadError(orderErrorMessage(e));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const setOrderStatus = useCallback(
    async (number: string, status: OrderStatus, note?: string): Promise<string | null> => {
      try {
        await api(`/admin/orders/${encodeURIComponent(number)}/status`, { body: { status, note: note || undefined }, token });
        const fresh = await api<AdminOrder>(`/admin/orders/${encodeURIComponent(number)}`, { token });
        setData((d) => ({ ...d, orders: d.orders.map((o) => (o.number === number ? fresh : o)) }));
        return null;
      } catch (e) {
        return orderErrorMessage(e);
      }
    },
    [token],
  );

  const saveProduct = useCallback(
    async (product: AdminProduct, originalSlug?: string): Promise<string | null> => {
      try {
        const body = { ...product, imagePath: product.image };
        const saved = originalSlug
          ? await api<AdminProduct>(`/admin/products/${encodeURIComponent(originalSlug)}`, { method: 'PUT', body, token })
          : await api<AdminProduct>('/admin/products', { body, token });
        setData((d) => {
          const exists = originalSlug && d.products.some((p) => p.slug === originalSlug);
          return { ...d, products: exists ? d.products.map((p) => (p.slug === originalSlug ? saved : p)) : [...d.products, saved] };
        });
        return null;
      } catch (e) {
        return orderErrorMessage(e);
      }
    },
    [token],
  );

  const deleteProduct = useCallback(
    async (slug: string): Promise<string | null> => {
      try {
        await api(`/admin/products/${encodeURIComponent(slug)}`, { method: 'DELETE', token });
      } catch (e) {
        return orderErrorMessage(e);
      }
      setData((d) => ({ ...d, products: d.products.filter((p) => p.slug !== slug) }));
      return null;
    },
    [token],
  );

  const value = useMemo(
    () => ({ ...data, ready, loadError, reload, setOrderStatus, saveProduct, deleteProduct }),
    [data, ready, loadError, reload, setOrderStatus, saveProduct, deleteProduct],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminState {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used inside <AdminProvider>');
  return ctx;
}
