import http.server, os, urllib.parse, json
ROOT = {"name": "west-1"}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/__set":
            ROOT["name"] = urllib.parse.parse_qs(u.query)["root"][0]
            self.send_response(200); self.end_headers(); self.wfile.write(ROOT["name"].encode()); return
        rel = u.path.lstrip("/")
        cands = [f"r2/{ROOT['name']}/{rel}", f"r2/store/{rel}"] if rel.endswith(".json") else [f"r2/store/{rel}"]
        for c in cands:
            if os.path.isfile(c) and ".." not in rel:
                b = open(c, "rb").read()
                self.send_response(200)
                self.send_header("Content-Type", "application/json" if c.endswith(".json") else "image/png")
                self.send_header("Content-Length", str(len(b))); self.send_header("Cache-Control", "no-store"); self.end_headers()
                self.wfile.write(b); return
        self.send_response(404); self.end_headers()
    do_HEAD = do_GET
http.server.ThreadingHTTPServer(("127.0.0.1", 9100), H).serve_forever()
