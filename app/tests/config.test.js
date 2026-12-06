import { describe, it, expect } from 'vitest';
import { cargarConfig } from '../src/config.js';

describe('configuración', () => {
  it('usa memoria cuando no hay base de datos', () => {
    const config = cargarConfig({ INSTANCIA: 'app1' });

    expect(config.db).toBeNull();
    expect(config.vault).toBeNull();
    expect(config.instancia).toBe('app1');
    expect(config.caosHabilitado).toBe(false);
  });

  it('lee la base de datos y Vault desde el entorno', () => {
    const config = cargarConfig({ DB_HOST: 'postgres', VAULT_ADDR: 'http://vault:8200', CAOS_HABILITADO: 'true' });

    expect(config.db).toEqual({ host: 'postgres', puerto: 5432, base: 'ventas' });
    expect(config.vault.archivoToken).toBe('/vault/token/app-token');
    expect(config.caosHabilitado).toBe(true);
  });
});
