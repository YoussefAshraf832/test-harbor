const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 8080;
const DATA_FILE = path.join(__dirname, 'harbor-data.json');

function send(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

function notFound(res, message) {
  send(res, 404, { errors: [{ code: 'NOT_FOUND', message }] });
}

// x-total-count is the full count. The body holds only the requested page.
function sendList(res, items, url) {
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const pageSize = Math.max(1, Number(url.searchParams.get('page_size')) || 10);
  const start = (page - 1) * pageSize;
  send(res, 200, items.slice(start, start + pageSize), { 'x-total-count': String(items.length) });
}

function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { errors: [{ code: 'METHOD_NOT_ALLOWED', message: req.method }] });
  }

  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/{2,}/g, '/');

  // Re-read on every request, so edits to the JSON apply without a restart.
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

  if (pathname === '/') return send(res, 200, data);

  if (pathname === '/api/v2.0/projects') {
    const name = url.searchParams.get('project_name');
    if (name !== data.project) return notFound(res, `project ${name} not found`);
    return send(res, 200, [{ name }]);
  }

  const reposMatch = pathname.match(/^\/api\/v2\.0\/projects\/([^/]+)\/repositories$/);
  if (reposMatch) {
    if (reposMatch[1] !== data.project) return notFound(res, 'project not found');
    const repos = data.repositories.map(({ artifacts, ...repo }) => ({ ...repo, artifact_count: artifacts.length }));
    return sendList(res, repos, url);
  }

  const artifactsMatch = pathname.match(/^\/api\/v2\.0\/projects\/([^/]+)\/repositories\/([^/]+)\/artifacts$/);
  const tagsMatch = pathname.match(/^\/api\/v2\.0\/projects\/([^/]+)\/repositories\/([^/]+)\/artifacts\/([^/]+)\/tags$/);
  const match = artifactsMatch || tagsMatch;
  if (match) {
    const repo = data.repositories.find((r) => r.name === `${data.project}/${match[2]}`);
    if (match[1] !== data.project || !repo) return notFound(res, 'repository not found');
    if (artifactsMatch) return sendList(res, repo.artifacts, url);
    const digest = decodeURIComponent(tagsMatch[3]);
    const artifact = repo.artifacts.find((a) => a.digest === digest);
    if (!artifact) return notFound(res, 'artifact not found');
    return sendList(res, artifact.tags, url);
  }

  return notFound(res, `no route for ${pathname}`);
}

const server = http.createServer((req, res) => {
  res.on('finish', () => console.log(new Date().toISOString(), req.method, req.url, res.statusCode));
  try {
    handle(req, res);
  } catch (err) {
    send(res, 500, { errors: [{ code: 'INTERNAL', message: err.message }] });
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`Harbor mock on http://0.0.0.0:${PORT}`));
