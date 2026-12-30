/* Serves the local test build at the same address the test pages expect. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '.test-site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };

module.exports = () => new Promise((resolve) => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, path.normalize(new URL(request.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    fs.readFile(file, (error, data) => {
      response.writeHead(error ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain' });
      response.end(error ? '' : data);
    });
  }).listen(4173, '127.0.0.1', () => resolve(server));
});
