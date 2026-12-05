from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from hashlib import sha256
from io import BytesIO
import json
import openpyxl
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
import os
import contacts
from field_clients import delete_field_client, read_field_clients, save_field_client
from catalog import Catalog, LOCK
from urllib.parse import parse_qs, urlsplit
html = Path(os.environ.get('PREMIUM_HTML','output/Premium-Plus.html'))
workbook = Path(os.environ.get('PREMIUM_WORKBOOK','output/Trasowka-Klienci-zaktualizowana.xlsx'))
files = {
    '/dzien/': Path('work/dzien/index.html'),
    '/dzien/contacts.js': Path('work/dzien/contacts.js'),
    '/dzien/premium-plus.png': Path('work/dzien/premium-plus.png'),
    '/dzien/vendor/xlsx-0.20.3.min.js': Path('work/dzien/vendor/xlsx-0.20.3.min.js'),
    '/': html, '/pobierz': html, '/trasowka.xlsx': workbook,
    '/pobierz-trasowke': Path('work/download-page.html'),
    '/raport-aktualnosci': Path('output/Raport-aktualnosci-trasowki.html'),
    '/raport-aktualnosci.xlsx': Path('output/Raport-aktualnosci-trasowki.xlsx'),
    '/plan-okresowki': Path('output/Plan-okresowki-i-uzupelnienia.html'),
    '/plan-okresowki.xlsx': Path('output/Plan-okresowki-i-uzupelnienia.xlsx'),
    '/manifest.webmanifest': Path('work/pwa/manifest.webmanifest'),
    '/worker.js': Path('work/pwa/worker.js'),
    '/install.js': Path('work/pwa/install.js'),
    '/ikona-192.png': Path('work/pwa/ikona-192.png'),
    '/ikona-512.png': Path('work/pwa/ikona-512.png'),
    '/android': Path('work/pwa/android.html'),
    '/Kontakty-Premium-Plus.apk': Path('output/Kontakty-Premium-Plus.apk'),
}
content_types = {
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.webmanifest': 'application/manifest+json',
    '.js': 'application/javascript; charset=utf-8',
    '.png': 'image/png',
    '.apk': 'application/vnd.android.package-archive',
}
catalog = Catalog(html, workbook)
contacts.init()
catalog.recover()
server_release = sha256(Path(__file__).read_bytes() + Path(contacts.__file__).read_bytes() +
                        Path(__file__).with_name('catalog.py').read_bytes()).digest()

def module_version(document=None):
    if document is None:
        document = html.read_bytes()
    parts = (server_release, document, *(files[route].read_bytes() for route in
        ('/manifest.webmanifest','/worker.js','/install.js','/ikona-192.png','/ikona-512.png')))
    digest = sha256()
    for part in parts:
        digest.update(sha256(part).digest())
    return digest.hexdigest()


def report_workbook(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 15000:
        raise ValueError('Nieprawidłowa liczba wierszy.')
    if not isinstance(rows[0], list) or not 1 <= len(rows[0]) <= 20:
        raise ValueError('Nieprawidłowe kolumny raportu.')
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = 'Raport'
    widths = [0] * len(rows[0])
    for index, row in enumerate(rows, 1):
        if not isinstance(row, list) or len(row) != len(widths):
            raise ValueError('Nieprawidłowy wiersz raportu.')
        for column, value in enumerate(row, 1):
            if type(value) not in (str, int):
                raise ValueError('Nieprawidłowe pole raportu.')
            if isinstance(value, str):
                value = ILLEGAL_CHARACTERS_RE.sub('', value)
            cell = sheet.cell(index, column, value)
            if isinstance(value, str):
                cell.data_type = 's'
            cell.alignment = Alignment(vertical='top', wrap_text=True)
            widths[column - 1] = max(widths[column - 1], min(46, len(str(value)) + 2))
            if index == 1:
                cell.font = Font(bold=True, color='FFFFFF')
                cell.fill = PatternFill('solid', fgColor='176753')
    for column, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(column)].width = max(width, 12)
    sheet.freeze_panes = 'A2'
    sheet.auto_filter.ref = sheet.dimensions
    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()


class Handler(BaseHTTPRequestHandler):
    def send_json(self, payload, status=200):
        data = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        route = urlsplit(self.path).path
        if route not in ('/api/history','/api/catalog','/api/catalog/routes','/api/report.xlsx','/api/dzien/field-client'):
            self.send_error(404)
            return
        if self.headers.get('Sec-Fetch-Site') not in (None, 'same-origin') or self.headers.get_content_type() != 'application/json':
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 16 * 1024 * 1024:
                self.send_error(413)
                return
            command = json.loads(self.rfile.read(length))
            if route == '/api/report.xlsx':
                data = report_workbook(command['rows'])
                self.send_response(200)
                self.send_header('Content-Type', content_types['.xlsx'])
                self.send_header('Content-Length', str(len(data)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(data)
                return
            with LOCK:
                catalog.recover()
                if route == '/api/dzien/field-client':
                    operation = command.get('operation', 'save')
                    if operation == 'delete':
                        result = delete_field_client(catalog, command['id'])
                    elif operation == 'save':
                        result = save_field_client(catalog, command)
                    else:
                        raise ValueError('Nieznana operacja.')
                elif route == '/api/catalog':
                    result = catalog.apply(command)
                elif route == '/api/catalog/routes':
                    result = {'routes':catalog.suggest(command)}
                else:
                    _,_,clients=catalog.read()
                    result = contacts.change(command,{c['id'] for c in clients})
        except (ValueError, KeyError, IndexError, TypeError) as error:
            message=str(error) if (route.startswith('/api/catalog') or route == '/api/dzien/field-client') and isinstance(error,ValueError) else 'Nieprawidłowe dane wpisu'
            self.send_json({'error': message},400)
            return
        except OSError:
            self.send_json({'error':'Zapis jest niedostępny. Sprawdź ponownie stan kartoteki.'},503)
            return
        self.send_json(result)

    def do_GET(self):
        try:
            with LOCK:
                catalog.recover()
                self.get_current()
        except (ConnectionError, BrokenPipeError):
            return
        except OSError:
            self.send_json({'error':'Dane są chwilowo niedostępne.'},503)

    def get_current(self):
        request = urlsplit(self.path)
        route = request.path
        if route == '/api/dzien/clients':
            _, _, entries = catalog.read()
            fields = ('id', 'name', 'address', 'city', 'phone', 'nip', 'package')
            self.send_json({'clients': [
                {field: entry.get(field, '') for field in fields}
                for entry in entries if not entry.get('archived')
            ], 'fieldClients': read_field_clients(workbook)})
            return
        if route == '/api/version':
            self.send_json({'version': module_version()})
            return
        if route == '/api/history':
            self.send_json(contacts.history())
            return
        if route == '/api/catalog':
            raw_id = parse_qs(request.query).get('klient', [''])[0]
            try:
                self.send_json(catalog.details(int(raw_id) if raw_id else None))
            except (TypeError, ValueError) as error:
                self.send_json({'error':str(error)},400)
            return
        if route not in files or not files[route].is_file():
            self.send_error(404)
            return
        file = files[route]
        data = file.read_bytes()
        if route == '/':
            if self.headers.get('Sec-Fetch-Dest') != 'iframe':
                data = data.replace(b'<header>', b'<header><p><a style="color:inherit" href="/dzien/">Dzie&#324; handlowca: wizyty i trasy</a></p>', 1)
            release_meta = f'<meta name="module-version" content="{module_version(data)}">'.encode()
            data = data.replace(b'</title>', b'</title>'+release_meta, 1)
            data = data.replace(b'data-sync="off"', b'data-sync="on"', 1)
            data = data.replace(b'</title>', b'</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/ikona-192.png"><meta name="theme-color" content="#123a32"><script defer src="/install.js"></script>', 1)
        self.send_response(200)
        self.send_header('Content-Type', content_types.get(file.suffix,'text/html; charset=utf-8'))
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        if route == '/pobierz' or file.suffix in ('.xlsx', '.apk'):
            self.send_header('Content-Disposition',f'attachment; filename="{file.name}"')
        self.end_headers()
        self.wfile.write(data)
if __name__ == '__main__':
    ThreadingHTTPServer((os.environ.get('PREMIUM_HOST', '127.0.0.1'), int(os.environ.get('PREMIUM_PORT', 3000))), Handler).serve_forever()
