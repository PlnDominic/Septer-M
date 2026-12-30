'use client';

import type { MouseEvent, ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SearchIcon } from '@/components/icons';
import { STATUS_META, type OrderStatus } from '@/lib/admin/types';

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="mb-2 inline-flex py-1 text-sm text-muted hover:text-ink">← {children}</Link>;
}

export function Card({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-xl border border-line bg-white ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          {title && <h2 className="text-sm">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** One figure in a <StatStrip>. With `href`, the whole tile is a link. */
export function StatTile({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <span className="block text-sm text-muted">{label}{href && <span aria-hidden> →</span>}</span>
      <span className="mt-1 block font-display text-2xl tabular-nums tracking-tight sm:text-3xl">{value}</span>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </>
  );
  const cls = 'block min-w-0 bg-white p-4 sm:p-5';
  return href ? <Link href={href} className={`${cls} transition hover:bg-mist/60`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function StatStrip({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">{children}</div>;
}

/* Colour is kept for states that need someone's attention; finished states stay quiet. The label always says the state. */
const NEEDS_ATTENTION: OrderStatus[] = ['pending_payment', 'paid', 'processing', 'refunded'];
const DOT: Record<OrderStatus, string> = {
  pending_payment: 'bg-amber-500', paid: 'bg-blue-500', processing: 'bg-violet-500', shipped: 'bg-sky-500',
  delivered: 'bg-green-600', cancelled: 'bg-neutral-400', refunded: 'bg-red-500',
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${NEEDS_ATTENTION.includes(status) ? m.tone : 'border border-line text-ink'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[status]}`} aria-hidden />
      {m.label}
    </span>
  );
}

/** A small set of choices where exactly one is on. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-lg border border-line bg-white p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-sm transition ${value === o.id ? 'bg-ink font-medium text-white' : 'text-muted hover:bg-mist hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <SearchIcon width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className={`${inputClass} pl-9`} />
    </div>
  );
}

export function ErrorBanner({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      <span>{children}</span>
      {onRetry && <button type="button" onClick={onRetry} className="shrink-0 font-medium underline">Try again</button>}
    </div>
  );
}

/** Placeholder rows while loading, so the page does not jump when the data lands. */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" className="space-y-3 p-4 sm:p-5">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-mist motion-reduce:animate-none" aria-hidden />)}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-muted">{children}</p>;
}

/** Click anywhere on a table row to open it. The row's own link stays for keyboards and screen readers. */
export function useRowLink() {
  const router = useRouter();
  return (href: string) => (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, label, [data-no-row]')) return;
    if (window.getSelection()?.toString()) return;
    if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
    else router.push(href);
  };
}

export const rowClass = 'cursor-pointer border-t border-line transition hover:bg-mist/60';

export const inputClass = 'h-10 w-full rounded-lg border border-line bg-white px-3 text-sm outline-none transition focus:border-ink';
export const btnPrimary = 'inline-flex h-10 items-center justify-center rounded-lg bg-ink px-4 text-sm font-medium text-white transition hover:bg-brand hover:text-ink disabled:opacity-40';
export const btnGhost = 'inline-flex h-10 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-medium transition hover:border-ink disabled:opacity-40 disabled:hover:border-line';

export const th = 'bg-mist/50 px-4 py-2.5 text-left text-xs font-medium text-muted sm:px-5';
export const td = 'px-4 py-3 text-sm sm:px-5';

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
