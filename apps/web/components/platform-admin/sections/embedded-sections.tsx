'use client';

import dynamic from 'next/dynamic';
import { isProductModuleActive } from '@g360/shared';
import { useSearchParams } from 'next/navigation';
import { Vision360Provider } from '@/components/ui/vision360-context';
import { Vision360Sidebar } from '@/components/ui/vision360-sidebar';
import { useAdmin } from '../admin-context';
import type { SectionKey } from '../admin-sections';
import { LoadingBlock, Segmented } from '../admin-ui';


/**
 * Telas do sistema da empresa reaproveitadas no Portal Admin. As chamadas
 * delas passam pela ponte do Portal (cabeçalho da empresa selecionada); cada
 * uma só é baixada quando a seção abre.
 */
const UsersPage = dynamic(() => import('@/app/(app)/users/page'), { loading: () => <LoadingBlock rows={6} /> });
const GeneralSettingsPage = dynamic(() => import('@/app/(app)/settings/page'), { loading: () => <LoadingBlock rows={6} /> });
const VisibilitySettingsPage = dynamic(() => import('@/app/(app)/settings/visibilidade/page'), { loading: () => <LoadingBlock rows={6} /> });
const OrgPage = dynamic(() => import('@/app/(app)/org/page'), { loading: () => <LoadingBlock rows={6} /> });
const ExternalIntegrationsPage = dynamic(() => import('@/app/(app)/settings/integracoes/page'), { loading: () => <LoadingBlock rows={6} /> });
const PrivacidadePage = dynamic(() => import('@/app/(app)/privacidade/page'), { loading: () => <LoadingBlock rows={6} /> });
const PortalAdminPage = dynamic(() => import('@/app/(app)/settings/portal/page'), { loading: () => <LoadingBlock rows={6} /> });
const PrizeConnectorsPanel = dynamic(() => import('@/components/gestao-premio/prize-connectors-panel').then((m) => m.PrizeConnectorsPanel), { loading: () => <LoadingBlock rows={6} /> });

export function EmbeddedSection({ section }: { section: SectionKey }) {
  return (
    <div className="embedded-admin-page min-w-0">
      {section === 'users' && <UsersPage />}
      {section === 'generalSettings' && <GeneralSettingsPage />}
      {section === 'visibilityAdmin' && <VisibilitySettingsPage />}
      {section === 'privacidade' && <PrivacidadePage />}
      {section === 'portalAdmin' && <PortalAdminPage />}
      {section === 'externalIntegrations' && <IntegrationsWithPrize />}
      {section === 'orgStructure' && (
        <Vision360Provider>
          <OrgPage />
          <Vision360Sidebar />
        </Vision360Provider>
      )}
    </div>
  );
}

function IntegrationsWithPrize() {
  const { setParams } = useAdmin();
  const params = useSearchParams();
  const prizeActive = isProductModuleActive('prize');
  const tab = prizeActive && params.get('tab') === 'prize' ? 'prize' : 'external';
  if (!prizeActive) return <ExternalIntegrationsPage />;
  return (
    <div className="space-y-4">
      <Segmented<'external' | 'prize'>
        label="Tipo de integração"
        value={tab}
        onChange={(next) => setParams({ tab: next === 'prize' ? 'prize' : null })}
        options={[{ value: 'external', label: 'APIs externas' }, { value: 'prize', label: 'Integrações do Prêmio' }]}
      />
      {tab === 'external' ? <ExternalIntegrationsPage /> : <PrizeConnectorsPanel embedded canAdmin />}
    </div>
  );
}
