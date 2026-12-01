'use client';

import { useTheme } from 'next-themes';

/**
 * Paleta dos gráficos do Portal Admin nos dois temas. O tema claro mantém a
 * paleta validada da tela de visitantes; o escuro usa os passos da mesma rampa
 * validados contra a superfície dos cartões escuros (#0f1524): séries com
 * contraste >= 3:1, rampa ordinal com degraus visíveis e sequencial que some
 * na superfície perto do zero.
 */
export interface VizPalette {
  surface: string;
  grid: string;
  axis: string;
  muted: string;
  track: string;
  series: [string, string, string];
  ordinal: string[];
  sequential: string[];
  empty: string;
}

export const VIZ_LIGHT: VizPalette = {
  surface: '#ffffff',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  muted: '#6f6d66',
  track: '#cde2fb',
  series: ['#2a78d6', '#eb6834', '#1baf7a'],
  ordinal: ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#104281'],
  sequential: ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'],
  empty: '#f0efec',
};

export const VIZ_DARK: VizPalette = {
  surface: '#0f1524',
  grid: '#1f2838',
  axis: '#2c3648',
  muted: '#9aa3b5',
  track: '#172a4a',
  series: ['#338ced', '#e76624', '#00a888'],
  ordinal: ['#1757ac', '#2370cd', '#519ced', '#84b9f3', '#b6d5f8'],
  sequential: ['#0e3d7e', '#0f4a96', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7'],
  empty: '#161e2d',
};

export function useVizPalette(): VizPalette {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === 'dark' ? VIZ_DARK : VIZ_LIGHT;
}
