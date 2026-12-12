// @ts-check
import assert from 'node:assert/strict';

/**
 * Page Object para la navegación principal, tema, modales y comprobaciones responsive.
 */
export class ShellPage {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
  }

  /** @param {boolean} dark */
  async ensureTheme(dark) {
    const isDark = (await this.page.locator('html').getAttribute('data-theme')) === 'dark';
    if (isDark !== dark) {
      await this.page
        .getByRole('button', { name: dark ? 'Activar tema oscuro' : 'Activar tema claro' })
        .click();
    }
  }

  async toggleToDark() {
    await this.page.getByRole('button', { name: 'Activar tema oscuro' }).click();
  }

  async toggleToLight() {
    await this.page.getByRole('button', { name: 'Activar tema claro' }).click();
  }

  async theme() {
    return this.page.locator('html').getAttribute('data-theme');
  }

  async goToSongs() {
    await this.page.getByRole('button', { name: 'Canciones', exact: true }).click();
  }

  async goToSetlists() {
    await this.page.getByRole('button', { name: 'Repertorios', exact: true }).click();
  }

  async goToConnect() {
    await this.page.getByRole('button', { name: 'Conectar', exact: true }).click();
  }

  async goBack() {
    await this.page.getByRole('button', { name: 'Volver', exact: true }).click();
  }

  async cancelModal() {
    await this.page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  }

  async confirmModalDelete() {
    await this.page.locator('#modal').getByRole('button', { name: 'Eliminar', exact: true }).click();
  }

  async pressEscape() {
    await this.page.keyboard.press('Escape');
  }

  async navFlexDirection() {
    return this.page
      .locator('nav[aria-label="Principal"]')
      .evaluate((nav) => getComputedStyle(nav).flexDirection);
  }

  /**
   * Comprueba desbordamiento horizontal y tamaño táctil >= 48px con texto al 200%.
   */
  async assertLargeTextLayoutAndTargets() {
    await this.page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    assert(
      await this.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Shared layout overflow with large text',
    );
    assert(
      await this.page.locator('nav[aria-label="Principal"] button').evaluateAll((buttons) =>
        buttons.every((button) => {
          const box = button.getBoundingClientRect();
          return box.width >= 48 && box.height >= 48;
        }),
      ),
      'Navigation touch targets smaller than 48px',
    );
    await this.page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
  }
}
