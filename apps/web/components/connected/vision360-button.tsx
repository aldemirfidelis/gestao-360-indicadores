'use client';

import { Network } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-provider';
import { Button, type ButtonProps } from '@/components/ui/button';
import { useVision360 } from '@/components/ui/vision360-context';
import { cn } from '@/lib/utils';

/**
 * Abre a Visão 360° de qualquer registro conectado (indicador, objetivo, OKR,
 * desvio, plano, projeto, processo, documento, reunião, área...). Some para
 * quem não tem a permissão de consulta da Visão 360°.
 */
export function Vision360Button({
  type,
  id,
  label = 'Visão 360°',
  compact = false,
  className,
  variant = 'outline',
  size = 'sm',
}: {
  type: string;
  id: string | null | undefined;
  label?: string;
  compact?: boolean;
  className?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
}) {
  const { hasPermission } = useAuth();
  const { open } = useVision360();
  if (!id || !hasPermission(['vision360:view'])) return null;
  return (
    <Button
      type="button"
      variant={variant}
      size={compact ? 'icon' : size}
      className={cn(compact ? 'h-8 w-8' : 'gap-1.5', className)}
      onClick={() => open(type, id)}
      title="Ver tudo o que está ligado a este registro"
      aria-label={compact ? label : undefined}
    >
      <Network className="h-4 w-4" aria-hidden="true" />
      {!compact && label}
    </Button>
  );
}
