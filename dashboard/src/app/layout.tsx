import type { Metadata } from 'next';
import { Inter, Instrument_Serif, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Sidebar } from '@/components/Sidebar';
import { ThemeProvider, themeInitScript } from '@/components/ThemeProvider';
import { Curtain } from '@/components/Curtain';
import { PageTransition } from '@/components/PageTransition';
import { Gate } from '@/components/Gate';
import { SmoothScroll, Spotlight } from '@/components/Chrome';

const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-sans', display: 'swap' });
const display = Instrument_Serif({
  subsets: ['latin', 'latin-ext'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});
const mono = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'AI Call Agent — GIGA.ba',
  description: 'Telefonska AI korisnička služba za Giga.ba — SIP, Gemini Live, katalog i narudžbe.',
  icons: { icon: '/brand/giga-logo.png' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="bs"
      className={`dark ${inter.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="app-grid app-grain">
        <ThemeProvider>
          <Gate>
            <Curtain />
            <Spotlight />
            <div className="relative z-[2] flex h-screen overflow-hidden">
              <Sidebar />
              <main id="scroll-area" className="scroll-thin relative flex-1 overflow-y-auto">
                <div className="mx-auto max-w-[1560px] px-6 py-7 lg:px-10">
                  <PageTransition>{children}</PageTransition>
                </div>
              </main>
            </div>
            <SmoothScroll targetId="scroll-area" />
          </Gate>
        </ThemeProvider>
      </body>
    </html>
  );
}
