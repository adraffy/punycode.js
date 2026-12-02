// Zero-dependency static server for previewing the demo: npm run demo
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('../demo/', import.meta.url).pathname;
const PORT = Number(process.env.PORT) || 8080;
const TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
};

createServer(async (req, res) => {
	let path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname));
	if (path.endsWith('/')) path += 'index.html';
	try {
		const body = await readFile(join(ROOT, path));
		res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
		res.end(body);
	} catch {
		res.writeHead(404).end('not found');
	}
}).listen(PORT, () => console.log(`http://localhost:${PORT}/`));
