import type { Metadata } from 'next';
import './globals.css';
import { Sidebar } from '@/components/Sidebar';

export const metadata: Metadata = {
  title: 'GIGA AI VOICE — Dashboard',
  description: 'Lokalni SIP Voice AI prototip za Giga.ba (Faza 1)',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bs">
      <body>
        <div className="flex h-screen overflow-hidden">
          <Sidebar />
          <main className="flex-1 overflow-y-auto scroll-thin">
            <div className="mx-auto max-w-[1500px] px-6 py-6">{children}</div>
          </main>
        </div>
      </body>
    </html>
  );
}
