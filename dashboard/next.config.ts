import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Dashboard priča sa gateway-om direktno na http://127.0.0.1:4001 (NEXT_PUBLIC_GATEWAY_URL).
  // Next 16 u dev režimu blokira cross-origin pristup svojim resursima, a pristupamo
  // mu i preko 127.0.0.1 i preko localhost — zato oba.
  allowedDevOrigins: ['127.0.0.1', 'localhost', '*.local'],
  // Isključen dev indikator ("N" kružić) — preklapao je footer u sidebaru.
  devIndicators: false,
};

export default nextConfig;
