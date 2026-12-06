import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.URL || 'http://balanceador:8080';
const porInstancia = new Counter('respuestas_por_instancia');
const cabeceras = { headers: { 'Content-Type': 'application/json' } };

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 40 },
    { duration: '1m', target: 40 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    'respuestas_por_instancia{instancia:app1}': ['count>0'],
    'respuestas_por_instancia{instancia:app2}': ['count>0'],
    'respuestas_por_instancia{instancia:app3}': ['count>0'],
  },
};

export default function () {
  const info = http.get(`${BASE}/api/v1/info`);
  check(info, { 'info responde 200': (r) => r.status === 200 });
  porInstancia.add(1, { instancia: info.headers['X-Instancia'] || 'desconocida' });

  const productos = http.get(`${BASE}/api/v1/productos`);
  check(productos, { 'productos responde 200': (r) => r.status === 200 });

  if (Math.random() < 0.3) {
    const pedido = JSON.stringify({ productoId: 1 + Math.floor(Math.random() * 4), cantidad: 1 });
    const respuesta = http.post(`${BASE}/api/v1/pedidos`, pedido, cabeceras);
    check(respuesta, { 'pedido registrado': (r) => r.status === 201 });
  }

  sleep(0.3);
}
