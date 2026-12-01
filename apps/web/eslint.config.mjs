import { FlatCompat } from '@eslint/eslintrc';
import { fileURLToPath } from 'node:url';

const compat = new FlatCompat({ baseDirectory: fileURLToPath(new URL('.', import.meta.url)) });

export default [
  { ignores: ['.next/**', 'public-active/**', 'next-env.d.ts'] },
  ...compat.extends('next/core-web-vitals'),
  { rules: { '@next/next/no-html-link-for-pages': 'off' } },
];
