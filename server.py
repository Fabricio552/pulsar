"""Zero-dependency static HTTP server for Pulsar PWA."""

from __future__ import annotations

import argparse
import http.server
import mimetypes
import os
import socketserver
from functools import partial


class PulsoRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Serves static assets with strict MIME types and no-cache headers."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".csv": "text/csv; charset=utf-8",
        ".png": "image/png",
        ".ico": "image/x-icon",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:
        # Keep logs concise and readable.
        super().log_message(format, *args)


class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Servidor local de Pulsar")
    parser.add_argument("--host", default="127.0.0.1", help="Host de escucha (por defecto 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8080, help="Puerto HTTP (por defecto 8080)")
    args = parser.parse_args()

    mimetypes.init()
    root_dir = os.path.dirname(os.path.abspath(__file__))
    handler = partial(PulsoRequestHandler, directory=root_dir)

    with ReusableTCPServer((args.host, args.port), handler) as httpd:
        print(f"Pulsar disponible en http://{args.host}:{args.port}/")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor detenido.")


if __name__ == "__main__":
    main()
