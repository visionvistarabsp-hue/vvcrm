import type { Metadata } from 'next';
import { Manrope, Inter } from 'next/font/google';
import './globals.css';

const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: {
    default: 'SalesPoint CRM',
    template: '%s · SalesPoint CRM',
  },
  description: 'Real estate sales CRM — leads, bookings, commissions.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${inter.variable}`}>
      {/*
       * Scoped to <body> only: some browser extensions (e.g. ColorZilla) add
       * attributes such as `cz-shortcut-listen="true"` to the body before React
       * hydrates, which produces an attribute-only mismatch. This suppresses
       * that one element's attribute warning and does not hide child mismatches.
       */}
      <body suppressHydrationWarning className="font-sans">{children}</body>
    </html>
  );
}