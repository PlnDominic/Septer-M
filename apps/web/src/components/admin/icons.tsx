import type { SVGProps } from 'react';

const base = (p: SVGProps<SVGSVGElement>) => ({
  width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p,
});

export const HomeIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" /></svg>);
export const OrdersIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>);
export const ProductsIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M9 3h6v4H9z" /><path d="M8 7h8l1 3v11H7V10z" /><path d="M7 13h10" /></svg>);
export const CustomersIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.2-5.5 6.5-5.5s5.700 2 6.500 5.500" /><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18 15c1.800.8 3 2.500 3.500 5" /></svg>);
export const PromoIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.500" cy="8.500" r="1.200" /></svg>);
export const ReviewsIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="m12 3.500 2.600 5.300 5.900.9-4.300 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800-4.300-4.100 5.900-.9z" /></svg>);
export const SettingsIcon = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>);
