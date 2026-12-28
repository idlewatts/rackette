"""Rackette short links: stores share payloads so links can be #s=<id> instead of the whole rack.

POST /api/s  body = the same base64url(deflate-raw(JSON)) a long #r= link carries -> {"id": "..."}
GET  /api/s/<id>  -> that payload
Ids are a hash of the payload, so sharing the same rack twice gives the same link. Python stdlib only.
"""
import base64, hashlib, json, os, re, time, zlib
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA = os.environ.get('DATA', '/data')
MAX_BODY = 256 * 1024          # a big rack is ~5 KB
MAX_JSON = 4 * 1024 * 1024
MAX_FILES = int(os.environ.get('MAX_FILES', '50000'))
RATE = int(os.environ.get('RATE_PER_HOUR', '60'))
ID = re.compile(r'^[A-Za-z0-9_-]{10}$')
BODY = re.compile(rb'^[A-Za-z0-9_-]+$')
hits = defaultdict(deque)
ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'


def valid(body):
    try:
        raw = base64.urlsafe_b64decode(body + b'=' * (-len(body) % 4))
        d = zlib.decompressobj(-15); js = d.decompress(raw, MAX_JSON)
        if d.unconsumed_tail: return False
        b = json.loads(js)
        return isinstance(b, dict) and isinstance(b.get('items'), list)
    except Exception:
        return False


class H(BaseHTTPRequestHandler):
    server_version = 'rackette-share'
    sys_version = ''

    def send(self, code, body=b'', ctype='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store' if code != 200 or self.command == 'POST' else 'public, max-age=31536000, immutable')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/healthz': return self.send(200, b'ok\n', 'text/plain')
        m = re.match(r'^/api/s/([^/?#]+)$', self.path)
        if not m or not ID.match(m[1]): return self.send(404, b'{"error":"not found"}')
        try:
            with open(os.path.join(DATA, m[1]), 'rb') as f: return self.send(200, f.read(), 'text/plain')
        except FileNotFoundError:
            return self.send(404, b'{"error":"not found"}')

    def do_POST(self):
        if self.path != '/api/s': return self.send(404, b'{"error":"not found"}')
        ip = self.headers.get('X-Real-IP') or self.client_address[0]
        q, now = hits[ip], time.time()
        while q and q[0] < now - 3600: q.popleft()
        if len(q) >= RATE: return self.send(429, b'{"error":"too many links, try later"}')
        n = int(self.headers.get('Content-Length') or 0)
        if not 0 < n <= MAX_BODY: return self.send(413, b'{"error":"too big"}')
        body = self.rfile.read(n).strip()
        if not BODY.match(body) or not valid(body): return self.send(400, b'{"error":"not a rack"}')
        dig = hashlib.sha256(body).digest()
        sid = base64.urlsafe_b64encode(dig).decode()[:10]
        # Chat apps and terminals drop a trailing - or _ from a link, so an id never ends with one.
        if sid[-1] in '-_': sid = sid[:9] + ALNUM[dig[9] % len(ALNUM)]
        path = os.path.join(DATA, sid)
        if not os.path.exists(path):
            if len(os.listdir(DATA)) >= MAX_FILES: return self.send(507, b'{"error":"link store full"}')
            tmp = path + '.tmp'
            with open(tmp, 'wb') as f: f.write(body)
            os.replace(tmp, path)
        q.append(now)
        self.send(200, json.dumps({'id': sid}).encode())

    def log_message(self, fmt, *a):
        if self.command == 'POST': print('%s %s' % (self.address_string(), fmt % a), flush=True)


if __name__ == '__main__':
    os.makedirs(DATA, exist_ok=True)
    ThreadingHTTPServer(('', int(os.environ.get('PORT', '8081'))), H).serve_forever()
