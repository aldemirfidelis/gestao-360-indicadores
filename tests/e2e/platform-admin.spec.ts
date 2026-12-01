import { expect, test } from '@playwright/test';
import { platformAdminCredentials } from './helpers';

test('Platform Admin faz login, seleciona empresa e lista usuarios', async ({ page }) => {
  await page.goto('/platform-admin/login');

  await page.getByLabel('E-mail interno').fill(platformAdminCredentials.email);
  await page.getByLabel('Senha').fill(platformAdminCredentials.password);
  await page.getByRole('button', { name: 'Entrar' }).click();

  await page.waitForURL('**/platform-admin');
  const sections = page.getByRole('navigation', { name: 'Seções do Admin Global' }).first();
  await expect(sections).toBeVisible();

  await sections.getByRole('button', { name: 'Usuários e permissões' }).click();
  await expect(page.getByRole('button', { name: /Trocar empresa \(atual: / })).toBeVisible();

  await expect(page.getByText('admin@demo.com')).toBeVisible();
});
