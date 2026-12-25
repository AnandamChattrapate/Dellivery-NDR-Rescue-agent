import http from 'node:http';

export function createServer() {
  return http.createServer((req, res) => {
    const found = req.method === 'GET' && req.url === '/health';
    res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(found ? { status: 'ok' } : { error: 'not found' }));
  });
}
