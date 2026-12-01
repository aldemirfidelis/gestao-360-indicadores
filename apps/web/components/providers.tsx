'use client';

import { ReactNode, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/components/auth/auth-provider';
import { PortalConfigProvider } from '@/components/portal-admin/portal-config-provider';
import { CompanyBrandingProvider } from '@/components/brand/company-branding-provider';
import { PwaProvider } from '@/components/pwa/pwa-manager';
import { SiteTracker } from '@/components/marketing/site-tracker';

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <PortalConfigProvider>
            <CompanyBrandingProvider>
              <PwaProvider>
                {children}
                <Toaster position="top-right" richColors />
                <SiteTracker />
              </PwaProvider>
            </CompanyBrandingProvider>
          </PortalConfigProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
