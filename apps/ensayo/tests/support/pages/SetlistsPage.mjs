// @ts-check

/**
 * Page Object para la gestión de repertorios y ordenación por UUID.
 */
export class SetlistsPage {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
  }

  async openCreateForm() {
    const createBtn = this.page.getByRole('button', { name: 'Crear repertorio', exact: true });
    if (await createBtn.count()) {
      await createBtn.click();
    } else {
      await this.page.getByRole('button', { name: 'Nuevo repertorio', exact: true }).click();
    }
  }

  /** @param {string | RegExp} name */
  async openSetlist(name) {
    await this.page.getByRole('button', { name }).click();
  }

  /** @param {string} songId */
  async addSong(songId) {
    await this.page.getByLabel('Añadir canción', { exact: true }).selectOption(songId);
  }

  async save() {
    await this.page.getByRole('button', { name: 'Guardar repertorio', exact: true }).click();
  }

  async openDelete() {
    await this.page.getByRole('button', { name: 'Eliminar repertorio', exact: true }).click();
  }

  /**
   * @param {string} entryId
   * @param {-1 | 1} delta
   */
  async moveEntry(entryId, delta) {
    await this.page.locator(`[data-move="${entryId}"][data-delta="${delta}"]`).click();
  }

  /** @param {string} entryId */
  async removeEntry(entryId) {
    await this.page.locator(`[data-remove="${entryId}"]`).click();
  }

  async entryIds() {
    return this.page
      .locator('[data-entry-id]')
      .evaluateAll((rows) => rows.map((row) => /** @type {HTMLElement} */ (row).dataset.entryId));
  }

  async openFirstEntryInReader() {
    await this.page.locator('[data-read-entry]').first().click();
  }
}
