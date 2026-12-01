import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/auction-workspace';
import './globals.css';

export const metadata: Metadata = {
  title: 'RFQ / British Auctions',
  description: 'Manage RFQs, compare supplier quotes, and follow British Auctions in real time.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><Shell>{children}</Shell></body></html>;
}
