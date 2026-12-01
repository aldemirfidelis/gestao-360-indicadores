'use client';

import { useId, useMemo, useState } from 'react';
import { formatDayMonth, formatNumber, niceAxisMax } from './admin-format';
import { useVizPalette } from './admin-viz';

/**
 * Colunas diárias (uma série): barras finas com ponta arredondada, eixo com
 * números redondos, rótulo só no maior valor e no último dia, dica ao passar o
 * mouse ou focar e tabela equivalente para leitores de tela.
 */
export function DailyColumns({ data, label, valueLabel }: { data: Array<{ day: string; value: number }>; label: string; valueLabel: string }) {
  const viz = useVizPalette();
  const tableId = useId();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...data.map((item) => item.value), 0);
  const top = niceAxisMax(max);
  const ticks = [0, top / 2, top];
  const maxIndex = data.reduce((best, item, index) => (item.value > (data[best]?.value ?? -1) ? index : best), 0);
  const lastIndex = data.length - 1;
  const height = 210;

  return (
    <figure className="relative min-w-0">
      <div className="relative flex min-w-0 gap-2" role="img" aria-label={`${label}. Detalhes na tabela a seguir.`} aria-describedby={tableId}>
        <div aria-hidden="true" className="flex shrink-0 flex-col justify-between pb-6 text-right text-[11px] tabular-nums text-muted-foreground" style={{ height }}>
          {[...ticks].reverse().map((tick) => <span key={tick}>{formatNumber(tick)}</span>)}
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: height - 24 }}>
            {ticks.map((tick) => <span key={tick} className="block h-px w-full" style={{ background: tick === 0 ? viz.axis : viz.grid }} />)}
          </div>
          <ol className="relative flex items-end gap-0.5" style={{ height: height - 24 }}>
            {data.map((item, index) => {
              const pct = top > 0 ? (item.value / top) * 100 : 0;
              const showLabel = item.value > 0 && (index === maxIndex || index === lastIndex);
              return (
                <li key={item.day} className="relative flex h-full min-w-0 flex-1 items-end justify-center">
                  <button
                    type="button"
                    className="group/col relative flex h-full w-full items-end justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`${formatDayMonth(item.day)}: ${formatNumber(item.value)} ${valueLabel}`}
                    onPointerEnter={() => setActive(index)}
                    onPointerLeave={() => setActive((current) => (current === index ? null : current))}
                    onFocus={() => setActive(index)}
                    onBlur={() => setActive((current) => (current === index ? null : current))}
                  >
                    <span
                      className="block w-full max-w-6 rounded-t-[4px] transition-opacity group-hover/col:opacity-80"
                      style={{ height: `${Math.max(pct, item.value > 0 ? 2 : 0)}%`, background: viz.series[0] }}
                    />
                    {showLabel && (
                      <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold tabular-nums text-foreground" style={{ bottom: `calc(${pct}% + 4px)` }}>
                        {formatNumber(item.value)}
                      </span>
                    )}
                  </button>
                  {active === index && (
                    <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md">
                      <strong className="block text-sm tabular-nums">{formatNumber(item.value)}</strong>
                      <span className="text-muted-foreground">{valueLabel} · {formatDayMonth(item.day)}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <div aria-hidden="true" className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
            <span>{data[0] ? formatDayMonth(data[0].day) : ''}</span>
            <span>{data[lastIndex] ? formatDayMonth(data[lastIndex].day) : ''}</span>
          </div>
        </div>
      </div>
      {/* Uma <table> não encolhe para 1 px com `sr-only` (a altura de tabela é mínima e
          overflow não a recorta); o bloco em volta é que a reduz e recorta de fato. */}
      <div className="sr-only">
        <table id={tableId}>
          <caption>{label}</caption>
          <thead><tr><th scope="col">Dia</th><th scope="col">{valueLabel}</th></tr></thead>
          <tbody>{data.map((item) => <tr key={item.day}><td>{formatDayMonth(item.day)}</td><td>{item.value}</td></tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

/** Barras horizontais ordenadas (uma série): valor na ponta, trilho recessivo. */
export function RankedBars({ rows, label, valueLabel, emptyText = 'Sem dados no período.' }: { rows: Array<{ key: string; label: string; value: number; hint?: string }>; label: string; valueLabel: string; emptyText?: string }) {
  const viz = useVizPalette();
  const sorted = useMemo(() => [...rows].sort((a, b) => b.value - a.value), [rows]);
  const max = Math.max(...sorted.map((row) => row.value), 1);
  if (!sorted.some((row) => row.value > 0)) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul aria-label={label} className="space-y-3">
      {sorted.map((row) => (
        <li key={row.key} className="min-w-0">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={row.label}>{row.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {formatNumber(row.value)} <span className="sr-only">{valueLabel}</span>
              {row.hint && <span className="ml-1 text-xs font-normal text-muted-foreground">{row.hint}</span>}
            </span>
          </div>
          <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full" style={{ background: viz.track }}>
            <div className="h-2 rounded-full" style={{ width: `${Math.max(3, (row.value / max) * 100)}%`, background: viz.series[0] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

