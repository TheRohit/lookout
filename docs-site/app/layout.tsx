import { RootProvider } from 'fumadocs-ui/provider/next';
import type { Metadata } from 'next';
import './global.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://lookout.rohitm.dev'),
  title: {
    default: 'Lookout Documentation',
    template: '%s | Lookout',
  },
  description:
    'A local network dashboard for OpenWrt routers. Monitor devices, Wi-Fi health, DNS, per-device VPN, and 30-day history without cloud accounts.',
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <RootProvider>{children}</RootProvider>
      </body>
    </html>
  );
}
