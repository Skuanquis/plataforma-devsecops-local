const { Pool } = require('pg');
const { ErrorHttp } = require('../errores');

const aProducto = (fila) => ({
  id: fila.id,
  nombre: fila.nombre,
  precio: Number(fila.precio),
  stock: fila.stock,
});

const aPedido = (fila) => ({
  id: fila.id,
  productoId: fila.producto_id,
  cantidad: fila.cantidad,
  total: Number(fila.total),
  creadoEn: fila.creado_en,
});

function crearRepositorioPostgres({ host, puerto, base, usuario, password }) {
  const pool = new Pool({
    host,
    port: puerto,
    database: base,
    user: usuario,
    password,
    max: 5,
    connectionTimeoutMillis: 3000,
  });

  return {
    async verificar() {
      await pool.query('SELECT 1');
      return true;
    },

    async listarProductos() {
      const { rows } = await pool.query('SELECT id, nombre, precio, stock FROM productos ORDER BY id');
      return rows.map(aProducto);
    },

    async obtenerProducto(id) {
      const { rows } = await pool.query('SELECT id, nombre, precio, stock FROM productos WHERE id = $1', [id]);
      return rows[0] ? aProducto(rows[0]) : null;
    },

    async crearProducto({ nombre, precio, stock }) {
      const { rows } = await pool.query(
        'INSERT INTO productos (nombre, precio, stock) VALUES ($1, $2, $3) RETURNING id, nombre, precio, stock',
        [nombre, precio, stock],
      );
      return aProducto(rows[0]);
    },

    async listarPedidos() {
      const { rows } = await pool.query(
        'SELECT id, producto_id, cantidad, total, creado_en FROM pedidos ORDER BY id DESC LIMIT 100',
      );
      return rows.map(aPedido);
    },

    async crearPedido({ productoId, cantidad }) {
      const cliente = await pool.connect();
      try {
        await cliente.query('BEGIN');
        const { rows } = await cliente.query('SELECT precio, stock FROM productos WHERE id = $1 FOR UPDATE', [
          productoId,
        ]);
        if (!rows[0]) throw new ErrorHttp(404, 'Producto no encontrado');
        if (rows[0].stock < cantidad) throw new ErrorHttp(409, 'Stock insuficiente');

        await cliente.query('UPDATE productos SET stock = stock - $1 WHERE id = $2', [cantidad, productoId]);
        const resultado = await cliente.query(
          `INSERT INTO pedidos (producto_id, cantidad, total)
           VALUES ($1, $2, $3)
           RETURNING id, producto_id, cantidad, total, creado_en`,
          [productoId, cantidad, Number(rows[0].precio) * cantidad],
        );
        await cliente.query('COMMIT');
        return aPedido(resultado.rows[0]);
      } catch (error) {
        await cliente.query('ROLLBACK');
        throw error;
      } finally {
        cliente.release();
      }
    },

    async cerrar() {
      await pool.end();
    },
  };
}

module.exports = { crearRepositorioPostgres };
