// Joins the local auth and database services under one address, like Supabase does.
import http from 'node:http';

const routes = { '/auth/v1': 54329, '/rest/v1': 54328 };
http.createServer((req, res) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
    'access-control-expose-headers': '*',
  };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  const prefix = Object.keys(routes).find((p) => req.url.startsWith(p));
  if (!prefix) return res.writeHead(404, cors).end();
  const headers = { ...req.headers };
  // Hosted Supabase swaps the publishable key for the anonymous role.
  if (headers.authorization === `Bearer ${headers.apikey}`) delete headers.authorization;
  const upstream = http.request(
    { host: '127.0.0.1', port: routes[prefix], path: req.url.slice(prefix.length) || '/', method: req.method, headers },
    (reply) => {
      const out = Object.fromEntries(Object.entries(reply.headers).filter(([k]) => !k.startsWith('access-control')));
      res.writeHead(reply.statusCode, { ...out, ...cors });
      reply.pipe(res);
    },
  );
  upstream.on('error', () => res.writeHead(502, cors).end());
  req.pipe(upstream);
}).listen(54321, '127.0.0.1', () => console.log('Local Supabase at http://127.0.0.1:54321'));
