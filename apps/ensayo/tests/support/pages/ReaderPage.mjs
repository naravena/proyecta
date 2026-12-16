// @ts-check

/**
 * Page Object para la pantalla de lectura musical y transposición.
 */
export class ReaderPage {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
  }

  async waitLoaded() {
    await this.page.locator('.transpose strong').waitFor();
  }

  async currentKey() {
    return this.page.locator('.transpose strong').textContent();
  }

  /** @param {string} key */
  async waitForKey(key) {
    await this.page.waitForFunction(
      (expected) => document.querySelector('.transpose strong')?.textContent === expected,
      key,
    );
  }

  async transposeUp() {
    await this.page.getByRole('button', { name: 'Subir un semitono' }).click();
  }

  async transposeDown() {
    await this.page.getByRole('button', { name: 'Bajar un semitono' }).click();
  }

  async resetKey() {
    await this.page.getByRole('button', { name: 'Tono original', exact: true }).click();
  }

  async saveKeyInSetlist() {
    await this.page.getByRole('button', { name: 'Guardar tono en este repertorio' }).click();
    await this.page.getByText('Tono guardado solo en este repertorio.').waitFor();
  }

  async toggleChords() {
    await this.page.getByRole('switch', { name: /Mostrar acordes/ }).click();
  }

  async increaseFont() {
    await this.page.getByRole('button', { name: 'Ampliar letra' }).click();
  }

  async decreaseFont() {
    await this.page.getByRole('button', { name: 'Reducir letra' }).click();
  }

  async chartFontSize() {
    return this.page
      .locator('.song-content .chart')
      .first()
      .evaluate((chart) => parseFloat(getComputedStyle(chart).fontSize));
  }

  async chartText() {
    return this.page.locator('.song-content .chart').textContent();
  }

  async openAddToSetlist() {
    await this.page.getByRole('button', { name: 'Añadir a repertorio', exact: true }).click();
  }

  async goNext() {
    await this.page.getByRole('button', { name: 'Siguiente ›', exact: true }).click();
  }

  async goPrevious() {
    await this.page.getByRole('button', { name: '‹ Anterior', exact: true }).click();
  }
}
