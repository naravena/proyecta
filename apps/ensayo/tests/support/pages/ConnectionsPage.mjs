// @ts-check

/**
 * Page Object para conexión Turso, resolución de conflictos y descarga LAN.
 */
export class ConnectionsPage {
  /** @param {import('playwright').Page} page */
  constructor(page) {
    this.page = page;
  }

  async saveAndDownload() {
    await this.page.getByRole('button', { name: 'Guardar conexión y descargar', exact: true }).click();
  }

  async syncChanges() {
    await this.page.getByRole('button', { name: 'Sincronizar cambios', exact: true }).click();
  }

  async refreshFromTurso() {
    await this.page.getByRole('button', { name: 'Actualizar desde Turso', exact: true }).click();
  }

  async disconnect() {
    await this.page.getByRole('button', { name: 'Desconectar', exact: true }).click();
  }

  async reviewConflict() {
    await this.page.getByRole('button', { name: 'Revisar conflicto', exact: true }).click();
  }

  async deferConflict() {
    await this.page.getByRole('button', { name: 'Decidir después', exact: true }).click();
  }

  async chooseGroupVersion() {
    await this.page.getByRole('button', { name: 'Usar versión del grupo', exact: true }).click();
  }

  async chooseKeepLocal() {
    await this.page.getByRole('button', { name: 'Conservar este dispositivo', exact: true }).click();
  }

  async confirmKeepLocal() {
    await this.page.getByRole('button', { name: 'Conservar mis cambios', exact: true }).click();
  }

  async confirmDiscardAndUseGroup() {
    await this.page
      .getByRole('button', { name: 'Descartar y usar versión del grupo', exact: true })
      .click();
  }

  /** @param {string} url */
  async downloadFromLan(url) {
    await this.page.locator('#lan-url').fill(url);
    await this.page.getByRole('button', { name: 'Descargar canciones', exact: true }).click();
  }
}
