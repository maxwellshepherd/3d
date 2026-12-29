#!/usr/bin/env python3
"""Look at the site on this computer:  python3 serve.py [port]   (needs nothing but Python)"""
import functools
import http.server
import os
import socket
import sys
import threading

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'          # keep connections open: a model is several hundred files
    disable_nagle_algorithm = True
    wbufsize = -1
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript',
                      '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.json': 'application/json', '.webmanifest': 'application/manifest+json'}

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128


class Server6(Server):
    address_family = socket.AF_INET6


handler = functools.partial(Handler, directory=os.path.dirname(os.path.abspath(__file__)))
main = Server(('127.0.0.1', port), handler)
try:                                       # "localhost" means ::1 first on Windows; without this every connection waits for a time-out
    threading.Thread(target=Server6(('::1', port), handler).serve_forever, daemon=True).start()
except OSError:
    pass
print(f'Open http://localhost:{port}/  (Ctrl+C stops the server)', flush=True)
try:
    main.serve_forever()
except KeyboardInterrupt:
    pass
