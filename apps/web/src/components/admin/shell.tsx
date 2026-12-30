'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth-provider';
import { useAdmin } from '@/lib/admin/store';
import { useAdminQuery } from '@/lib/admin/use-admin-query';
import { TO_FULFIL } from '@/lib/admin/types';
import { CloseIcon, MenuIcon } from '@/components/icons';
import { CustomersIcon, HomeIcon, OrdersIcon, ProductsIcon, PromoIcon, ReviewsIcon, SettingsIcon } from './icons';
import { ErrorBanner, Loading } from './ui';

/** Grouped so related screens sit together. */
const NAV = [
  {
    group: 'Shop',
    items: [
      { href: '/admin', label: 'Dashboard', Icon: HomeIcon },
      { href: '/admin/orders', label: 'Orders', Icon: OrdersIcon },
      { href: '/admin/products', label: 'Products', Icon: ProductsIcon },
      { href: '/admin/customers', label: 'Customers', Icon: CustomersIcon },
    ],
  },
  {
    group: 'Marketing',
    items: [
      { href: '/admin/promos', label: 'Promo codes', Icon: PromoIcon },
      { href: '/admin/reviews', label: 'Reviews', Icon: ReviewsIcon },
    ],
  },
  { group: 'Account', items: [{ href: '/admin/settings', label: 'Settings', Icon: SettingsIcon }] },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { ready, loadError, reload, ordersVersion } = useAdmin();
  const { data: counts } = useAdminQuery<Record<string, number>>('/orders/counts', ordersVersion);
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const toFulfil = TO_FULFIL.reduce((n, s) => n + (counts?.[s] ?? 0), 0);

  const active = (href: string) => (href === '/admin' ? pathname === href : pathname.startsWith(href));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const nav = (
    <nav aria-label="Admin" className="flex flex-col gap-4">
      {NAV.map((g) => (
        <div key={g.group}>
          <p className="mb-1 px-3 text-xs text-muted">{g.group}</p>
          <ul className="space-y-0.5">
            {g.items.map(({ href, label, Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={active(href) ? 'page' : undefined}
                  className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm transition ${
                    active(href) ? 'bg-ink font-medium text-white' : 'text-ink hover:bg-mist'
                  }`}
                >
                  <Icon className={active(href) ? 'text-brand' : 'text-muted'} />
                  <span className="flex-1">{label}</span>
                  {href === '/admin/orders' && ready && toFulfil > 0 && (
                    <span className="rounded-full bg-brand px-2 text-xs font-semibold tabular-nums text-ink">
                      {toFulfil}<span className="sr-only"> to fulfil</span>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const brand = (
    <Link href="/admin" className="flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white p-1">
        <Image src="/brand/mark.png" alt="" width={462} height={534} className="h-full w-auto" />
      </span>
      <span className="font-display">Septer<span className="text-brand">•M</span> <span className="font-sans text-xs font-normal text-muted">Admin</span></span>
    </Link>
  );

  const footer = (
    <div className="mt-auto border-t border-line pt-3 text-sm">
      <p className="truncate px-3 py-1 text-xs text-muted">{user?.email}</p>
      <Link href="/" className="flex min-h-9 items-center rounded-lg px-3 hover:bg-mist">View store</Link>
      <button type="button" onClick={() => void signOut()} className="flex min-h-9 w-full items-center rounded-lg px-3 text-left hover:bg-mist">Sign out</button>
    </div>
  );

  return (
    <div className="admin flex min-h-screen flex-1 bg-mist">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm">Skip to content</a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line bg-white p-3 lg:flex">
        <div className="px-3 pt-2">{brand}</div>
        {nav}
        {footer}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-white px-4 py-2 lg:hidden">
          {brand}
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="admin-menu" aria-label={open ? 'Close menu' : 'Open menu'} className="-mr-2 flex h-11 w-11 items-center justify-center">
            {open ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
        {open && (
          <div className="fixed inset-x-0 bottom-0 top-[61px] z-20 bg-ink/30 lg:hidden" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div id="admin-menu" className="flex max-h-full flex-col gap-4 overflow-y-auto border-b border-line bg-white p-3">{nav}{footer}</div>
          </div>
        )}

        <main id="admin-main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {loadError && <ErrorBanner onRetry={reload}>Couldn’t load the shop data: {loadError}</ErrorBanner>}
          {ready ? children : <Loading rows={6} />}
        </main>
      </div>
    </div>
  );
}
