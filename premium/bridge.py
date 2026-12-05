"""Adapt the original Premium Plus request handler to the local browser runtime."""
from base64 import b64encode
from io import BytesIO
import json
from urllib.parse import urlsplit

import serve


class Headers(dict):
    def get_content_type(self):
        return "application/json"


class LocalHandler(serve.Handler):
    def __init__(self, path, body):
        self.path = path
        self.headers = Headers({"Content-Length": str(len(body))})
        self.rfile = BytesIO(body)
        self.wfile = BytesIO()
        self.status = 200
        self.response_headers = {}

    def send_response(self, code, message=None):
        self.status = code

    def send_header(self, name, value):
        self.response_headers[name] = value

    def end_headers(self):
        pass

    def send_error(self, code, message=None, explain=None):
        self.send_json({"error": message or "Plik jest niedostępny w tej kopii."}, code)


def local_request(path, method, body):
    route = urlsplit(path).path
    if route == "/pobierz-trasowke":
        path = "/trasowka.xlsx"
    handler = LocalHandler(path, body.encode())
    if method == "POST":
        handler.do_POST()
    elif method == "GET":
        handler.do_GET()
    else:
        handler.send_error(405)
    return json.dumps({
        "status": handler.status,
        "headers": handler.response_headers,
        "body": b64encode(handler.wfile.getvalue()).decode(),
    })
