# Smallest Python web service FBNEX can run: listen on 0.0.0.0 and the port in PORT.
import os
from http.server import BaseHTTPRequestHandler, HTTPServer


class Hello(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"fbnex-example-python")


HTTPServer(("0.0.0.0", int(os.environ["PORT"])), Hello).serve_forever()
