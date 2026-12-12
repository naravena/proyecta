// @ts-check

/**
 * Page Object para la vista de catálogo, creación/edición de canciones e import/export.
 */
export class CatalogPage {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
  }

  async addSampleSong() {
    await this.page.getByRole('button', { name: 'Probar con una canción de ejemplo' }).click();
  }

  /** @param {string | RegExp} title */
  async openSong(title) {
    await this.page.getByRole('button', { name: title }).click();
  }

  /** @param {string} title */
  async openSongActions(title) {
    await this.page.getByRole('button', { name: `Acciones de ${title}`, exact: true }).click();
  }

  async openNewSongForm() {
    await this.page.getByRole('button', { name: 'Nueva canción', exact: true }).click();
  }

  async saveSong() {
    await this.page.getByRole('button', { name: 'Guardar canción', exact: true }).click();
  }

  async openEditSong() {
    await this.page.getByRole('button', { name: 'Editar canción', exact: true }).click();
  }

  async openDeleteSong() {
    await this.page.getByRole('button', { name: 'Eliminar canción', exact: true }).click();
  }

  async openExportAll() {
    await this.page.getByRole('button', { name: 'Exportar canciones', exact: true }).click();
  }

  async openExportSingle() {
    await this.page.getByRole('button', { name: 'Exportar canción', exact: true }).click();
  }

  async clickSaveJson() {
    await this.page.getByRole('button', { name: 'Guardar JSON', exact: true }).click();
  }

  async openImport() {
    await this.page.getByRole('button', { name: 'Importar', exact: true }).click();
  }

  /**
   * @param {string} name
   * @param {string} content
   * @param {string} [mimeType]
   */
  async uploadImportFile(name, content, mimeType = 'application/json') {
    await this.page
      .locator('#import-file')
      .setInputFiles({ name, mimeType, buffer: Buffer.from(content) });
  }

  /** @param {string} text */
  async search(text) {
    await this.page.getByRole('searchbox').fill(text);
  }

  async filterInSetlists() {
    await this.page.getByRole('button', { name: 'En repertorios', exact: true }).click();
  }

  async filterAll() {
    await this.page.getByRole('button', { name: 'Todas', exact: true }).click();
  }
}
