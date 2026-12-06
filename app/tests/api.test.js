import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { crearApp } from '../src/app.js';
import { crearRepositorioMemoria } from '../src/repositorios/memoria.js';
import { crearLogger } from '../src/logger.js';

const config = { instancia: 'prueba', version: '0.0.0-test', caosHabilitado: true };
const logger = crearLogger({ ...config, nivelLog: 'silent' });

let app;

beforeEach(() => {
  const repositorio = crearRepositorioMemoria([{ nombre: 'Teclado', precio: 100, stock: 5 }]);
  app = crearApp({ config, logger, repositorio });
});

describe('salud y metadatos', () => {
  it('responde UP en /health', async () => {
    const respuesta = await request(app).get('/health');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({ status: 'UP', instancia: 'prueba' });
  });

  it('responde READY cuando el repositorio está disponible', async () => {
    const respuesta = await request(app).get('/ready');

    expect(respuesta.status).toBe(200);
  });

  it('devuelve la versión y la instancia en /api/v1/info', async () => {
    const respuesta = await request(app).get('/api/v1/info');

    expect(respuesta.body).toEqual({ servicio: 'ventas-api', version: '0.0.0-test', instancia: 'prueba' });
    expect(respuesta.headers['x-instancia']).toBe('prueba');
  });

  it('expone métricas en formato Prometheus', async () => {
    await request(app).get('/api/v1/productos');

    const respuesta = await request(app).get('/metrics');

    expect(respuesta.status).toBe(200);
    expect(respuesta.text).toContain('http_requests_total{metodo="GET",ruta="/api/v1/productos",codigo="200"} 1');
    expect(respuesta.text).toContain('app_info{version="0.0.0-test",instancia="prueba"} 1');
  });

  it('responde 404 en rutas inexistentes', async () => {
    const respuesta = await request(app).get('/no-existe');

    expect(respuesta.status).toBe(404);
  });
});

describe('productos', () => {
  it('lista los productos', async () => {
    const respuesta = await request(app).get('/api/v1/productos');

    expect(respuesta.body).toHaveLength(1);
  });

  it('obtiene un producto por id', async () => {
    const respuesta = await request(app).get('/api/v1/productos/1');

    expect(respuesta.body.nombre).toBe('Teclado');
  });

  it('responde 404 si el producto no existe', async () => {
    const respuesta = await request(app).get('/api/v1/productos/99');

    expect(respuesta.status).toBe(404);
  });

  it('responde 400 con un id inválido', async () => {
    const respuesta = await request(app).get('/api/v1/productos/abc');

    expect(respuesta.status).toBe(400);
  });

  it('crea un producto válido', async () => {
    const respuesta = await request(app).post('/api/v1/productos').send({ nombre: 'Mouse', precio: 50, stock: 3 });

    expect(respuesta.status).toBe(201);
    expect(respuesta.body).toMatchObject({ id: 2, nombre: 'Mouse' });
  });

  it('rechaza un producto sin precio', async () => {
    const respuesta = await request(app).post('/api/v1/productos').send({ nombre: 'Mouse' });

    expect(respuesta.status).toBe(400);
  });

  it('rechaza un JSON mal formado', async () => {
    const respuesta = await request(app)
      .post('/api/v1/productos')
      .set('Content-Type', 'application/json')
      .send('{"nombre":');

    expect(respuesta.status).toBe(400);
  });
});

describe('pedidos', () => {
  it('registra un pedido y descuenta el stock', async () => {
    const respuesta = await request(app).post('/api/v1/pedidos').send({ productoId: 1, cantidad: 2 });
    const producto = await request(app).get('/api/v1/productos/1');

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.total).toBe(200);
    expect(producto.body.stock).toBe(3);
  });

  it('rechaza un pedido sin stock suficiente', async () => {
    const respuesta = await request(app).post('/api/v1/pedidos').send({ productoId: 1, cantidad: 10 });

    expect(respuesta.status).toBe(409);
  });

  it('rechaza un pedido de un producto inexistente', async () => {
    const respuesta = await request(app).post('/api/v1/pedidos').send({ productoId: 9, cantidad: 1 });

    expect(respuesta.status).toBe(404);
  });

  it('rechaza una cantidad inválida', async () => {
    const respuesta = await request(app).post('/api/v1/pedidos').send({ productoId: 1, cantidad: 0 });

    expect(respuesta.status).toBe(400);
  });

  it('lista los pedidos registrados', async () => {
    await request(app).post('/api/v1/pedidos').send({ productoId: 1, cantidad: 1 });

    const respuesta = await request(app).get('/api/v1/pedidos');

    expect(respuesta.body).toHaveLength(1);
  });
});

describe('simulación de fallos', () => {
  it('marca la instancia como enferma', async () => {
    await request(app).post('/api/v1/caos/enfermo');

    const respuesta = await request(app).get('/health');

    expect(respuesta.status).toBe(503);
  });

  it('devuelve 503 mientras el modo de errores está activo', async () => {
    await request(app).post('/api/v1/caos/errores?segundos=30');

    const respuesta = await request(app).get('/api/v1/productos');

    expect(respuesta.status).toBe(503);
  });

  it('recupera la instancia', async () => {
    await request(app).post('/api/v1/caos/enfermo');
    await request(app).post('/api/v1/caos/errores');
    await request(app).post('/api/v1/caos/recuperar');

    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/api/v1/productos')).status).toBe(200);
  });

  it('no expone las rutas de caos si están deshabilitadas', async () => {
    const segura = crearApp({ config: { ...config, caosHabilitado: false }, logger, repositorio: crearRepositorioMemoria() });

    const respuesta = await request(segura).post('/api/v1/caos/enfermo');

    expect(respuesta.status).toBe(404);
  });
});
