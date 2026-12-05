"""Store clients collected during visits alongside the original route sheets."""
from datetime import datetime
import re

import openpyxl
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

SHEETS = {'client': 'Klienci terenowi', 'prospect': 'Potencjalni klienci'}
FIELDS = ('id', 'name', 'contact', 'phone', 'street', 'postal', 'city', 'nip',
          'coords', 'reminder')
HEADERS = ('ID', 'Nazwa', 'Osoba kontaktowa', 'Telefon', 'Ulica', 'Kod pocztowy',
           'Miejscowość', 'NIP', 'GPS', 'Przypomnienie')


def save_field_client(catalog, payload):
    kind = payload['kind']
    if kind not in SHEETS:
        raise ValueError('Wybierz rodzaj klienta.')
    values = []
    for field in FIELDS:
        value = payload.get(field, '')
        if not isinstance(value, str) or len(value) > 240 or ILLEGAL_CHARACTERS_RE.search(value):
            raise ValueError('Sprawdź dane klienta.')
        values.append(value.strip())
    client_id, name = values[:2]
    validate_id(client_id)
    if not name:
        raise ValueError('Podaj nazwę klienta.')
    if values[-1]:
        datetime.fromisoformat(values[-1])

    document, _, _ = catalog.read()
    book = openpyxl.load_workbook(catalog.workbook)
    try:
        target = SHEETS[kind]
        if target not in book:
            sheet = book.create_sheet(target)
            sheet.append(HEADERS)
            sheet.freeze_panes = 'B2'
        for title in SHEETS.values():
            if title not in book:
                continue
            sheet = book[title]
            matches = [cell.row for (cell,) in sheet.iter_rows(min_row=2, max_col=1)
                       if cell.value == client_id]
            if title == target:
                row = matches[0] if matches else sheet.max_row + 1
                for column, value in enumerate(values, 1):
                    cell = sheet.cell(row, column, value)
                    cell.data_type = 's'
                matches = matches[1:]
            for row in reversed(matches):
                sheet.delete_rows(row)
            sheet.auto_filter.ref = sheet.dimensions
        catalog.commit(document, book, [])
    finally:
        book.close()
    return {'saved': True}


def read_field_clients(path):
    book = openpyxl.load_workbook(path, read_only=True)
    try:
        return [
            {'kind': kind, **dict(zip(FIELDS, (value or '' for value in row)))}
            for kind, title in SHEETS.items() if title in book
            for row in book[title].iter_rows(min_row=2, max_col=len(FIELDS), values_only=True)
            if row[0]
        ]
    finally:
        book.close()

def validate_id(client_id):
    if not isinstance(client_id, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', client_id):
        raise ValueError('Nieprawidłowy identyfikator klienta.')


def delete_field_client(catalog, client_id):
    validate_id(client_id)
    document, _, _ = catalog.read()
    book = openpyxl.load_workbook(catalog.workbook)
    changed = False
    try:
        for title in SHEETS.values():
            if title not in book:
                continue
            sheet = book[title]
            matches = [cell.row for (cell,) in sheet.iter_rows(min_row=2, max_col=1)
                       if cell.value == client_id]
            for row in reversed(matches):
                sheet.delete_rows(row)
            if matches:
                sheet.auto_filter.ref = sheet.dimensions
                changed = True
        if changed:
            catalog.commit(document, book, [])
    finally:
        book.close()
    return {'saved': True}
