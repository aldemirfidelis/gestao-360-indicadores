import type { Metadata } from 'next';
import { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Portal Administrativo Global',
  robots: { index: false, follow: false },
  manifest: '/icons/manifest-admin.webmanifest',
  applicationName: 'G360 Admin',
  appleWebApp: { capable: true, title: 'G360 Admin', statusBarStyle: 'default' },
};

export default function PlatformAdminLayout({ children }: { children: ReactNode }) {
  return children;
}
