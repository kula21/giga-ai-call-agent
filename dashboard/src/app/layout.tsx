import type { Metadata } from 'next';
import './globals.css';
import { Sidebar } from '@/components/Sidebar';
import { ThemeProvider, themeInitScript } from '@/components/ThemeProvider';
import { Curtain } from '@/components/Curtain';
import { PageTransition } from '@/components/PageTransition';

export const metadata: Metadata = {
  title: 'GIGA AI VOICE — Dashboard',
  description: 'Lokalni SIP Voice AI prototip za Giga.ba (Faza 1)',
  icons: { icon: '/giga-logo.jpg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bs" className="dark" suppressHydrationWarning>
      <head>
        {/* tema se postavlja prije prvog rendera — nema bijeska */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <ThemeProvider>
          <Curtain />
          <div className="flex h-screen overflow-hidden">
            <Sidebar />
            <main className="scroll-thin flex-1 overflow-y-auto">
              <div className="mx-auto max-w-[1500px] px-6 py-7">
                <PageTransition>{children}</PageTransition>
              </div>
            </main>
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
