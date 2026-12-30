import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@septer-m/shared'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Stops other sites framing the shop or the admin (clickjacking).
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default config;
