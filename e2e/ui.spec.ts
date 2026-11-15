import { test, expect } from './fixtures';

test('UI móvil: navegación al pulgar, búsqueda, confirmación cancelable y adaptación sin desbordes', async ({ page, fixtureMatch }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Acceso del organizador' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('inicio-movil.png') });
  await page.getByLabel('Correo', { exact: true }).fill('organizador@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('FutbolDemo2026!');
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tus partidos' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Crear convocatoria' })).not.toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: 'Nuevo partido' }).click();
  await expect(page.getByLabel('Inicio (hora Bogotá)', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto(`/p/${fixtureMatch}`);
  const nav = page.getByRole('navigation', { name: 'Secciones del partido' });
  await expect(nav).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await nav.evaluate(el => getComputedStyle(el).position)).toBe(width <= 600 ? 'fixed' : 'sticky');
    for (const button of await nav.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44); expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: info.outputPath(`convocatoria-${width}.png`) });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Buscar participante').fill('Julian');
  const list = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lista de participantes' }) });
  await expect(list.getByText('Julián', { exact: true })).toBeVisible();
  await expect(list.getByText('Ana', { exact: true })).toHaveCount(0);
  await page.getByLabel('Buscar participante').clear();
  await page.getByRole('button', { name: 'Cerrar convocatoria ahora', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Volver' })).toBeFocused();
  await page.screenshot({ path: info.outputPath('confirmacion-movil.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText('Convocatoria abierta', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Efectivo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Caja · solo efectivo' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('caja-movil.png') });
  const bottom = await nav.boundingBox();
  expect(bottom!.y + bottom!.height).toBeCloseTo(844, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
});

test('lectura y controles mantienen contraste AA en las superficies principales', async ({ page, fixtureMatch }) => {
  await page.goto(`/p/${fixtureMatch}`);
  await expect(page.getByRole('heading', { name: 'Lista de participantes' })).toBeVisible();
  const failures = await page.locator('.card h2, .card p, .row strong, .row small, .stats span, .status-badge, .match-meta p, .lock-caption, .match-tools button').evaluateAll(elements => {
    function rgb(value: string) { return (value.match(/[\d.]+/g) ?? []).map(Number); }
    function luminance(c: number[]) { return c.slice(0, 3).map(x => { const v = x / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0); }
    return elements.flatMap(el => {
      if (!el.getClientRects().length || el.closest(':disabled')) return [];
      const style = getComputedStyle(el);
      let parent: Element | null = el; let background = [255, 255, 255];
      while (parent) {
        const value = rgb(getComputedStyle(parent).backgroundColor);
        if (value.length === 3 || value[3] === 1) { background = value; break; }
        parent = parent.parentElement;
      }
      const a = luminance(rgb(style.color)); const b = luminance(background);
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const minimum = parseFloat(style.fontSize) >= 24 ? 3 : 4.5;
      return ratio < minimum ? [{ text: el.textContent?.slice(0, 60), ratio }] : [];
    });
  });
  expect(failures).toEqual([]);
});
