import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leerCredencialesDb, conReintentos } from '../src/secretos.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('secretos', () => {
  it('lee las credenciales de Vault con el token del archivo', async () => {
    const archivoToken = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vault-')), 'token');
    fs.writeFileSync(archivoToken, 'token-de-prueba\n');
    const fetchFalso = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { data: { usuario: 'ventas_app', password: 'secreta' } } }),
    });
    vi.stubGlobal('fetch', fetchFalso);

    const credenciales = await leerCredencialesDb({
      direccion: 'http://vault:8200',
      archivoToken,
      ruta: 'secret/data/ventas/db',
    });

    expect(credenciales).toEqual({ usuario: 'ventas_app', password: 'secreta' });
    expect(fetchFalso.mock.calls[0][0]).toBe('http://vault:8200/v1/secret/data/ventas/db');
    expect(fetchFalso.mock.calls[0][1].headers['X-Vault-Token']).toBe('token-de-prueba');
  });

  it('falla si Vault rechaza el token', async () => {
    const archivoToken = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vault-')), 'token');
    fs.writeFileSync(archivoToken, 'invalido');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));

    await expect(
      leerCredencialesDb({ direccion: 'http://vault:8200', archivoToken, ruta: 'secret/data/ventas/db' }),
    ).rejects.toThrow('Vault respondió 403');
  });

  it('reintenta hasta que la operación funciona', async () => {
    const operacion = vi.fn().mockRejectedValueOnce(new Error('no disponible')).mockResolvedValue('ok');

    const resultado = await conReintentos(operacion, { intentos: 3, esperaMs: 1 });

    expect(resultado).toBe('ok');
    expect(operacion).toHaveBeenCalledTimes(2);
  });

  it('se rinde al agotar los intentos', async () => {
    const operacion = vi.fn().mockRejectedValue(new Error('caído'));

    await expect(conReintentos(operacion, { intentos: 2, esperaMs: 1 })).rejects.toThrow('caído');
  });
});
