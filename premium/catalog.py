"""Synchronize the live catalog and the route workbook under a recoverable file transaction."""
from collections import defaultdict
from copy import copy
from hashlib import sha256
from pathlib import Path
from threading import RLock
from tempfile import TemporaryDirectory
import json
import os
import re
import unicodedata

import openpyxl
from openpyxl.utils.cell import get_column_letter, range_boundaries
import contacts
from route_rows import insert_after

LOCK = RLock()
REPS = {'Grzegorz Sikora':'1. Teren Grzegorz','Adam Jarosz':'2. Teren Adam','Kuba':'3. Teren Kuba'}
DATA = re.compile(r'(<script id="data" type="application/json">)(.*?)(</script>)', re.S)
FIELDS = ('name','street','postcode','city','phone','alt','nip','pos')

def clean(value):
    return str(value if value is not None else '').strip()

def norm(value):
    text = unicodedata.normalize('NFKD', clean(value).casefold().replace('ł','l'))
    return ''.join(c for c in text if c.isalnum())

def address(street, postcode, city):
    return ', '.join(filter(None,[clean(street),' '.join(filter(None,[clean(postcode),clean(city)]))]))

def row_address(values):
    return address(' '.join(filter(None,map(clean,values[9:11]))),values[11],values[12])

def scope(row):
    return tuple(row[i] for i in (1,3,4))

def name_token(value):
    return norm(re.split(r'\s+\[',clean(value),maxsplit=1)[0])

def spreadsheet_value(value):
    return "'"+value if isinstance(value,str) and value.startswith('=') else value

def change_cells(row, updates):
    for index,value in updates.items():
        cell=row[index]
        cell.value=value
        if isinstance(value,str):cell.data_type='s'

def check_version(document, version):
    if version != sha256(document.encode()).hexdigest():
        raise ValueError('Kartoteka została zmieniona na innym urządzeniu. Otwórz formularz ponownie.')

def phone_valid(value):
    return re.fullmatch(r'\+?[\d\s()\-]+',value) and 7<=len(re.sub(r'\D','',value))<=15

def values_checked(data, creating):
    values={}
    for key in FIELDS:
        value=data.get(key,'')
        if not isinstance(value,str):
            raise ValueError('Nieprawidłowe dane klienta.')
        value=value.strip()
        if len(value)> (220 if key in ('name','street','pos') else 100):
            raise ValueError('Jedno z pól jest za długie.')
        values[key]=value
    if not values['name'] or not values['city'] or (creating and not all(values[k] for k in ('street','postcode','phone','pos'))):
        raise ValueError('Uzupełnij nazwę, ulicę i numer, kod pocztowy, miejscowość, telefon oraz system.')
    if values['postcode'] and not re.fullmatch(r'\d{2}-\d{3}',values['postcode']):
        raise ValueError('Wpisz kod pocztowy w formacie 00-000.')
    if any(values[k] and not phone_valid(values[k]) for k in ('phone','alt')):
        raise ValueError('Sprawdź numery telefonu. Użyj cyfr, spacji lub prefiksu +.')
    if values['nip']:
        if not re.fullmatch(r'[\d\s-]+',values['nip']):
            raise ValueError('NIP powinien mieć 10 cyfr.')
        values['nip']=re.sub(r'\D','',values['nip'])
        if len(values['nip'])!=10:
            raise ValueError('NIP powinien mieć 10 cyfr.')
    return values

def members_for(clients, client_id):
    client=next((c for c in clients if c['id']==client_id and not c.get('archived')),None)
    if not client:raise ValueError('Nie znaleziono aktywnego sklepu.')
    if client.get('keyPartner'):
        return [c for c in clients if c.get('keyPartner')==client['keyPartner'] and
                (norm(c['city']),norm(c['address']))==(norm(client['city']),norm(client['address']))]
    canonical=client.get('callStoreId',client['id'])
    return [c for c in clients if c.get('callStoreId',c['id'])==canonical]

def base_matches(book,members):
    coords={(r['rep'],r['day'],r['position']) for c in members for r in c.get('routes',[])}
    wanted_addresses={norm(c['address'] or c['city']) for c in members}
    wanted_names={name_token(c['name']) for c in members}
    wanted_nips={norm(c['nip']) for c in members if c.get('nip')}
    matched=[]
    for cells in book['Pełna Baza (Import)'].iter_rows(min_row=5):
        row=tuple(c.value for c in cells)
        if scope(row) not in coords or norm(row_address(row) or row[12]) not in wanted_addresses:
            continue
        if norm(row[13]) not in wanted_nips and not wanted_names.intersection(map(name_token,row[5:7])):
            continue
        matched.append(cells)
    if not matched:
        raise ValueError('Nie udało się potwierdzić tego sklepu w trasówce.')
    if len(matched)!=len(coords):
        raise ValueError('Wpisy sklepu różnią się między modułem a trasówką. Trzeba sprawdzić konkretny punkt przed zmianą.')
    return matched

def regional_matches(book,cells):
    rep,day,pos=(cells[i].value for i in (1,3,4))
    if rep not in REPS:return []
    sheet=book[REPS[rep]]
    nip=norm(cells[13].value)
    names=set(map(name_token,(cells[5].value,cells[6].value)))
    rows=[row for row in sheet.iter_rows(min_row=5) if row[0].value==pos and row[1].value==day and
          (name_token(row[2].value) in names or bool(nip and norm(row[6].value)==nip))]
    if len(rows)!=1:raise ValueError('Nie udało się potwierdzić pozycji w arkuszu przedstawiciela.')
    return rows

def route_candidates(book,city,postcode,street=''):
    by_route=defaultdict(list)
    for row in book['Pełna Baza (Import)'].iter_rows(min_row=5,values_only=True):
        if row[1] in REPS and isinstance(row[4],int) and str(row[2]).startswith(('Trasa główna','Trasa dedykowana')):
            by_route[(row[1],row[3])].append(row)
    result=[]
    for (rep,day),points in by_route.items():
        def score(row):
            if norm(city) and norm(row[12])==norm(city):
                return 3 if norm(street) and norm(row[9]) and re.sub(r'\d+$','',norm(street)).removeprefix('ul')==norm(row[9]).removeprefix('ul') else 2
            if len(postcode)==6 and clean(row[11])[:2]==postcode[:2]:return 1
            return 0
        anchor=max(points,key=lambda row:(score(row),row[4]))
        result.append(dict(rep=rep,day=day,after=anchor[4],city=anchor[12],score=score(anchor),
                           primary=str(anchor[2]).startswith('Trasa główna')))
    return sorted(result,key=lambda r:(-r['score'],not r['primary'],r['rep'],r['day']))

def remove_row(sheet,index):
    shifted=[]
    for rng in list(sheet.merged_cells.ranges):
        if rng.min_row<=index<=rng.max_row:raise ValueError('Nie można usunąć nagłówka trasy.')
        if rng.min_row>index:
            shifted.append(copy(rng))
            sheet.unmerge_cells(str(rng))
    sheet.row_dimensions.pop(index,None)
    for i in sorted(sheet.row_dimensions.keys()):
        if i>index:
            dim=sheet.row_dimensions.pop(i)
            dim.index=i-1
            sheet.row_dimensions[i-1]=dim
    sheet.delete_rows(index)
    for rng in shifted:
        rng.shift(row_shift=-1)
        sheet.merge_cells(str(rng))
    fix_filter(sheet)

def fix_filter(sheet):
    if sheet.auto_filter.ref:
        a,b,c,_=range_boundaries(sheet.auto_filter.ref)
        sheet.auto_filter.ref=f'{get_column_letter(a)}{b}:{get_column_letter(c)}{sheet.max_row}'

def route_summary(book, operations, old_max):
    base=book['Pełna Baza (Import)']
    for rep,day in operations:
        sheet=book[REPS[rep]]
        points=[row for row in sheet.values if row[1]==day]
        for cell in sheet['A']:
            if isinstance(cell.value,str) and re.match(r'^\s*▸\s*'+re.escape(day)+r'(?:\s*\(|\s*—)',cell.value,re.I):
                premium=sum(norm(r[3])=='klientpremium' and '+' not in clean(r[3]) for r in points)
                plus=sum('premium+' in clean(r[3]).lower() for r in points)
                tech=sum(bool(r[9]) for r in points)
                cell.value=re.sub(r'\(\d+ pkt[^)]*\)',f'({len(points)} pkt: {premium} Premium, {plus} Premium+, {tech} z systemem)',cell.value)
                break
    for row in book['Podsumowanie'].iter_rows():
        for cell in row:
            if cell.data_type=='f':cell.value=re.sub(r'\$'+str(old_max)+r'\b',f'${base.max_row}',cell.value)

def route_label(route):
    return f"{route['rep']} · {route['day']}"+(f", poz. {route['position']}" if route['position'] else '')

def update_call_sheet(book, members, updated):
    sheet=book['Plan dzwonienia Premium+']
    ids={(name_token(c['name']),norm(c['address']),norm(c['city'])) for c in members}
    matched=[row for row in sheet.iter_rows(min_row=2)
             if (name_token(row[1].value),norm(row[3].value),norm(row[2].value)) in ids]
    if updated is None:
        for row in reversed(matched):remove_row(sheet,row[0].row)
        return
    if not matched and (updated.get('keyPartner') or updated.get('excludeCalls') or updated['package']!='Premium+'):return
    values=['Z numerem do połączenia' if updated['phone'] or updated['alt'] else 'Brak numeru',
            updated['name'],updated['city'],updated['address'],
            ' / '.join(filter(None,[updated['phone'],updated['alt']])),updated['rep'],
            ' | '.join(dict.fromkeys(route_label(r) for r in updated['routes'])),updated.get('notes','')]
    if matched:
        for row in matched:change_cells(row,dict(enumerate(values)))
    else:
        insert_after(sheet,sheet.max_row,list(map(spreadsheet_value,values)))

def update_call_route_positions(book, operations):
    sheet=book['Plan dzwonienia Premium+']
    for cell in sheet['G'][1:]:
        if not isinstance(cell.value,str):continue
        for (rep,day),(removed,added) in operations.items():
            label=re.escape(f'{rep} · {day}, poz. ')
            cell.value=re.sub(r'('+label+r')(\d+)',lambda m:m[1]+str(move_position(int(m[2]),removed,added)),cell.value)

def move_position(value, removed, added):
    return value-sum(p<value for p in removed)+sum(p<value for p in added)

def adjust_positions(rows, operations, rep_index,day_index,pos_index, owner=None):
    for row in rows:
        pos=row[pos_index]
        rep=owner or row[rep_index].value
        op=operations.get((rep,row[day_index].value))
        if op and isinstance(pos.value,int):
            pos.value=move_position(pos.value,*op)

class Catalog:
    def __init__(self, html, workbook):
        self.html=html
        self.workbook=workbook
        self.journal=contacts.DB.with_suffix('.catalog-journal')

    def recover(self):
        if not self.journal.exists():return
        plan=json.loads(self.journal.read_text())
        for target in (self.workbook,self.html):
            step=plan['files'][str(target)]
            stage=Path(step['stage'])
            if stage.exists():
                os.replace(stage,target)
            elif sha256(target.read_bytes()).hexdigest()!=step['digest']:
                raise OSError('Nie można potwierdzić zapisu kartoteki.')
        if plan['removed']:
            with contacts.connection() as db:
                db.execute('PRAGMA secure_delete=ON')
                db.execute('BEGIN IMMEDIATE')
                marks=','.join('?' for _ in plan['removed'])
                db.execute(f"""DELETE FROM dismissed_missed WHERE id IN (SELECT id FROM entries
                    WHERE json_extract(payload,'$.client') IN ({marks}))""",plan['removed'])
                removed=db.execute(f"""DELETE FROM entries WHERE json_extract(payload,'$.client') IN ({marks})""",
                                   plan['removed']).rowcount
                if removed:db.execute('UPDATE revision SET value=value+1')
        self.journal.unlink()

    def read(self):
        document=self.html.read_text()
        match=DATA.search(document)
        if not match:raise ValueError('Brak danych kartoteki.')
        return document,match,json.loads(match[2])

    def details(self, client_id):
        document,_,clients=self.read()
        book=openpyxl.load_workbook(self.workbook)
        version=sha256(document.encode()).hexdigest()
        if client_id is None:return {'version':version}
        members=members_for(clients,client_id)
        rows=base_matches(book,members)
        client=next(c for c in members if c['id']==client_id)
        row=rows[0]
        return {'version':version,'client':dict(name=client['name'],
            street=' '.join(filter(None,[clean(row[9].value),clean(row[10].value)])),
            postcode=clean(row[11].value),city=clean(row[12].value),phone=client['phone'],
            alt=client['alt'],nip=client['nip'],pos=client['pos'])}

    def suggest(self, data):
        values=values_checked(data,True)
        book=openpyxl.load_workbook(self.workbook,read_only=True)
        try:
            return route_candidates(book,values['city'],values['postcode'],values['street'])
        finally:
            book.close()

    def commit(self, document, book, removed):
        plan={'files':{},'removed':removed}
        for path in (self.workbook,self.html):
            stage=path.with_suffix(path.suffix+'.catalog-stage')
            if path==self.workbook:
                book.save(stage)
            else:
                stage.write_text(document)
            with stage.open('rb') as stream:os.fsync(stream.fileno())
            plan['files'][str(path)]={'stage':str(stage),'digest':sha256(stage.read_bytes()).hexdigest()}
        temp=self.journal.with_suffix('.journal-tmp')
        temp.write_text(json.dumps(plan))
        with temp.open('rb') as stream:os.fsync(stream.fileno())
        os.replace(temp,self.journal)
        self.recover()

    def fill_phones(self, command, document, match, clients):
        name, cities, phone = command['name'], command['cities'], command['phone']
        if (not isinstance(name, str) or not name.strip() or not isinstance(cities, list)
            or not 1 <= len(cities) <= 20 or not all(isinstance(city, str) and city.strip() for city in cities)
            or not isinstance(phone, str) or not phone_valid(phone)):
            raise ValueError('Nieprawidłowe dane uzupełnienia telefonu.')
        phone = phone.strip()
        targets = {norm(city) for city in cities}
        points = [c for c in clients if not c.get('archived') and not c.get('callStoreId')
                  and c['package'] == 'Premium+' and name_token(c['name']) == name_token(name)
                  and norm(c['city']) in targets]
        if len(points) != len(targets) or {norm(c['city']) for c in points} != targets:
            raise ValueError('Nie udało się jednoznacznie dopasować wszystkich punktów klienta.')
        book = openpyxl.load_workbook(self.workbook)
        changed = 0
        for client in points:
            members = members_for(clients, client['id'])
            if any(c['phone'] and re.sub(r'\D', '', c['phone']) != re.sub(r'\D', '', phone) for c in members):
                raise ValueError('Co najmniej jeden punkt ma już inny numer telefonu.')
            if all(c['phone'] for c in members):
                continue
            updated = {**client, 'phone': phone}
            for row in base_matches(book, members):
                for regional in regional_matches(book, row):
                    change_cells(regional, {7: ' / '.join(filter(None, [phone, clean(row[15].value)]))})
                change_cells(row, {14: phone})
            update_call_sheet(book, members, updated)
            for member in members:
                member['phone'] = phone
            changed += 1
        if changed:
            encoded = json.dumps(clients, ensure_ascii=False).replace('<', '\\u003c')
            self.commit(document[:match.start(2)] + encoded + document[match.end(2):], book, [])
        book.close()
        return {'count': len(points)}

    def import_missing_phones(self, command, document, match, clients):
        rows = command.get('rows')
        if not isinstance(rows, list) or not rows or len(rows) > 4000:
            raise ValueError('Nieprawidłowa liczba wierszy w arkuszu.')

        def identity(name, city, address_text):
            return name_token(name), norm(city), norm(address_text or city)

        imported = defaultdict(set)
        for row in rows:
            if not isinstance(row, list) or len(row) != 23:
                raise ValueError('Nieprawidłowy wiersz trasówki.')
            _, *cells = row
            if clean(cells[7]).casefold() not in ('klient premium+', 'premium+'):
                continue
            phone = clean(cells[14])
            if phone and phone_valid(phone):
                key = identity(cells[5] or cells[6], cells[12], row_address(cells))
                imported[key].add(phone)

        active = defaultdict(list)
        for client in clients:
            if client.get('archived') or client.get('callStoreId') or client['package'] != 'Premium+':
                continue
            key = identity(client['name'], client['city'], client['address'])
            active[key].append(client)

        changes = []
        book = openpyxl.load_workbook(self.workbook)
        try:
            for key, phones in imported.items():
                points = active.get(key, [])
                if len(points) != 1 or len(phones) != 1:
                    continue
                client = points[0]
                members = members_for(clients, client['id'])
                if client['phone'] or any(member['phone'] for member in members):
                    continue
                phone, = phones
                sources = base_matches(book, members)
                if any(clean(row[14].value) for row in sources):
                    continue
                regional = [(row, regional_matches(book, row)) for row in sources]
                changes.append({'action':'phone','name':client['name'],'city':client['city'],
                                'address':client['address'],'phone':phone})
                if command['operation'] == 'phones-preview':
                    continue
                for row, matching_rows in regional:
                    for region_row in matching_rows:
                        change_cells(region_row, {7: ' / '.join(filter(None, [phone, clean(row[15].value)]))})
                    change_cells(row, {14: phone})
                update_call_sheet(book, members, {**client, 'phone': phone})
                for member in members:
                    member['phone'] = phone
            if command['operation'] == 'phones-apply' and changes:
                encoded = json.dumps(clients, ensure_ascii=False).replace('<', '\\u003c')
                self.commit(document[:match.start(2)] + encoded + document[match.end(2):], book, [])
        finally:
            book.close()
        return {'changes': changes}

    def import_commands(self, rows, clients):
        if not isinstance(rows, list) or not rows or len(rows) > 4000:
            raise ValueError('Nieprawidłowa liczba wierszy w arkuszu.')
        by_route = defaultdict(list)
        by_place = defaultdict(list)
        for client in clients:
            if client.get('archived') or client.get('keyPartner') or client['package'] != 'Premium+':
                continue
            key = name_token(client['name'])
            by_place[key, norm(client['city'])].append(client)
            for route in client.get('routes', []):
                by_route[key, route['rep'], route['day'], route['position']].append(client)

        book = openpyxl.load_workbook(self.workbook)
        try:
            baseline = {}
            for row in book['Pełna Baza (Import)'].iter_rows(min_row=5, values_only=True):
                for title in filter(None, map(name_token, row[5:7])):
                    baseline[(title, *scope(row))] = row
            changes = {}
            for row in rows:
                if not isinstance(row, list) or len(row) != 23:
                    raise ValueError('Nieprawidłowy wiersz trasówki.')
                line, *cells = row
                rep, day, position = clean(cells[1]), clean(cells[3]), clean(cells[4])
                current_name = clean(cells[5] or cells[6])
                if not current_name or clean(cells[7]).casefold() not in ('klient premium+', 'premium+'):
                    continue
                route = rep, day, int(position) if position.isdecimal() else None
                key = name_token(current_name)
                values = dict(zip(FIELDS, map(clean, [current_name, ' '.join(filter(None, map(clean, cells[9:11]))),
                    cells[11], cells[12], cells[14], cells[15], cells[13], cells[18]])))
                original = baseline.get((key, *route))
                if original and tuple(map(clean, cells[9:16])) == tuple(map(clean, original[9:16])) and clean(cells[18]) == clean(original[18]):
                    continue
                same_place = by_place.get((key, norm(values['city'])), [])
                full_address = norm(address(values['street'], values['postcode'], values['city']))
                candidates = by_route.get((key, *route)) or [c for c in same_place if norm(c['address']) == full_address]
                ids = {c.get('callStoreId') or c['id'] for c in candidates}
                if len(ids) > 1:
                    raise ValueError(f'Wiersz {line}: nie można jednoznacznie dopasować punktu.')
                values = values_checked(values, False)
                if ids:
                    client_id = ids.pop()
                    previous = changes.get(client_id)
                    if previous and previous['data'] != values:
                        raise ValueError(f'Wiersz {line}: różne dane tego samego punktu.')
                    changes[client_id] = dict(operation='edit', id=client_id, data=values, line=line)
                else:
                    if rep not in REPS or not day:
                        raise ValueError(f'Wiersz {line}: wybierz przedstawiciela i istniejący dzień trasy.')
                    if not any((item['rep'], item['day']) == (rep, day) for item in
                        route_candidates(book, values['city'], values['postcode'], values['street'])):
                        raise ValueError(f'Wiersz {line}: nie znaleziono wybranej trasy.')
                    identity = key, norm(address(values['street'], values['postcode'], values['city']))
                    previous = changes.get(identity)
                    if previous and (previous['data'], previous['rep'], previous['day']) != (values, rep, day):
                        raise ValueError(f'Wiersz {line}: powtórzony punkt ma różne dane.')
                    changes[identity] = dict(operation='add', data=values, rep=rep, day=day, confirmOther=True, line=line)
            return list(changes.values())
        finally:
            book.close()

    def import_route(self, command, document, clients):
        changes = self.import_commands(command.get('rows'), clients)
        if len(changes) > 50:
            raise ValueError('Jednorazowo można zapisać maksymalnie 50 zmian.')
        summary = [{'action': item['operation'], 'name': item['data']['name'],
                    'city': item['data']['city'], 'phone': item['data']['phone'],
                    'address': address(item['data']['street'], item['data']['postcode'], item['data']['city'])}
                   for item in changes]
        if command['operation'] == 'import-preview' or not changes:
            return {'changes': summary}
        with TemporaryDirectory() as temp:
            path = Path(temp)
            staging = Catalog(path / 'catalog.html', path / 'route.xlsx')
            staging.journal = path / 'catalog-journal'
            staged_id = staging.journal.with_suffix('.next-id')
            live_id = self.journal.with_suffix('.next-id')
            if live_id.exists():
                staged_id.write_bytes(live_id.read_bytes())
            staging.html.write_text(document)
            staging.workbook.write_bytes(self.workbook.read_bytes())
            for item in changes:
                try:
                    staging.apply({**item, 'operation': 'import-add' if item['operation'] == 'add' else 'edit',
                                   'version': sha256(staging.html.read_bytes()).hexdigest()})
                except ValueError as error:
                    raise ValueError(f"Wiersz {item['line']}: {error}") from error
            book = openpyxl.load_workbook(staging.workbook)
            try:
                self.commit(staging.html.read_text(), book, [])
                if staged_id.exists():
                    live_id.write_bytes(staged_id.read_bytes())
            finally:
                book.close()
        return {'changes': summary}

    def apply(self, command):
        document,match,clients=self.read()
        check_version(document,command.get('version'))
        op=command['operation']
        if op in ('phones-preview', 'phones-apply'):
            return self.import_missing_phones(command, document, match, clients)
        if op in ('import-preview', 'import-apply'):
            return self.import_route(command, document, clients)
        importing = op == 'import-add'
        if importing:
            op = 'add'
        if op == 'fill-phones':
            return self.fill_phones(command, document, match, clients)
        if op not in ('add','edit','delete'):raise ValueError('Nieznana operacja.')
        values=None if op=='delete' else values_checked(command['data'],op=='add' and not importing)
        book=openpyxl.load_workbook(self.workbook)
        base=book['Pełna Baza (Import)']
        old_max=base.max_row
        operations={}
        removed=[]
        updated=None
        if op=='add':
            candidates=route_candidates(book,values['city'],values['postcode'],values['street'])
            selected=next((r for r in candidates if (r['rep'],r['day'])==(command['rep'],command['day'])),None)
            if selected is None:raise ValueError('Wybierz istniejącą trasę i dzień.')
            if selected['score']==0 and command.get('confirmOther') is not True:
                raise ValueError('Potwierdź ręcznie trasę bez zgodnej miejscowości lub kodu.')
            full=address(values['street'],values['postcode'],values['city'])
            if any(norm(c['address'])==norm(full) and
                   (bool(values['nip']) and norm(c['nip'])==values['nip'] or norm(c['name'])==norm(values['name']))
                   for c in clients if not c.get('archived')):
                raise ValueError('Ten sklep już istnieje pod wskazanym adresem.')
            rep,day,after=selected['rep'],selected['day'],selected['after']
            anchor,=[r for r in base.iter_rows(min_row=5) if scope(tuple(c.value for c in r))==(rep,day,after)]
            regional,=regional_matches(book,anchor)
            operations[(rep,day)]=([], [after])
            adjust_positions(base.iter_rows(min_row=5),operations,1,3,4)
            adjust_positions(book[REPS[rep]].iter_rows(min_row=5),operations,0,1,0,rep)
            update_call_route_positions(book,operations)
            region,kind=anchor[0].value,anchor[2].value
            position=after+1
            # IDs are allocated monotonically, including after deleting the newest point.
            id_file=self.journal.with_suffix('.next-id')
            client_id=max(max(c['id'] for c in clients)+1,int(id_file.read_text()) if id_file.exists() else 0)
            id_file.write_text(str(client_id+1))
            insert_after(base,anchor[0].row,list(map(spreadsheet_value,[region,rep,kind,day,position,values['name'],
                values['name'],'Klient Premium+',None,values['street'],None,values['postcode'],values['city'],
                values['nip'],values['phone'],values['alt'],None,None,values['pos'],None,None,None])))
            insert_after(book[REPS[rep]],regional[0].row,list(map(spreadsheet_value,[position,day,values['name'],
                'Klient Premium+',None,full,values['nip'],' / '.join(filter(None,[values['phone'],values['alt']])),
                None,values['pos'],None,None])))
            insert_after(book['Spis Systemów (Baza)'],book['Spis Systemów (Baza)'].max_row,list(map(spreadsheet_value,[
                None,values['name'],None,values['city'],None,None,None,None,values['pos'],rep])))
            updated={**{key:values[key] for key in ('name','city','phone','alt','nip','pos')},'id':client_id,
                'address':full,'rep':rep,'region':region,'package':'Premium+','network':'','frequency':'','app':'','notes':'',
                'routes':[dict(rep=rep,day=day,position=position,kind=kind)]}
            clients.append(updated)
            update_call_sheet(book,[],updated)
        else:
            members=members_for(clients,command['id'])
            sources=base_matches(book,members)
            regional=defaultdict(list)
            for row in sources:
                for r in regional_matches(book,row):
                    regional[r[0].parent.title].append(r)
            identity={(name_token(c['name']),norm(c['city'])) for c in members}
            acceptable_names=identity|{(name_token(r[5].value),norm(r[12].value)) for r in sources}
            matched_stores={c['id'] for c in members}
            ambiguous_system=any(c['id'] not in matched_stores and (name_token(c['name']),norm(c['city'])) in acceptable_names for c in clients)
            systems=book['Spis Systemów (Baza)']
            system_rows=[] if ambiguous_system else [r for r in systems.iter_rows(min_row=5)
                if (name_token(r[1].value),norm(r[3].value)) in acceptable_names]
            period=book['Okresówka Grzegorz'] if 'Okresówka Grzegorz' in book.sheetnames else None
            period_rows=[] if not period else [r for r in period.iter_rows(min_row=2)
                if any(name_token(r[3].value)==name_token(c['name']) and norm(r[5].value)==norm(c['address']) for c in members)]
            if op=='delete':
                for row in sources:
                    _,rep,kind,day,pos=[c.value for c in row[:5]]
                    if rep in REPS and isinstance(pos,int):operations.setdefault((rep,day),([],[]))[0].append(pos)
                update_call_sheet(book,members,None)
                for title,rows in [*regional.items(), (base.title,sources), (systems.title,system_rows)]:
                    for idx in sorted({r[0].row for r in rows},reverse=True):remove_row(book[title],idx)
                if period:
                    for idx in sorted({r[0].row for r in period_rows},reverse=True):remove_row(period,idx)
                adjust_positions(base.iter_rows(min_row=5),operations,1,3,4)
                for rep in {r for r,_ in operations}:
                    adjust_positions(book[REPS[rep]].iter_rows(min_row=5),operations,0,1,0,rep)
                update_call_route_positions(book,operations)
                removed=sorted(matched_stores)
                clients=[c for c in clients if c['id'] not in matched_stores]
            else:
                full=address(values['street'],values['postcode'],values['city'])
                phones=' / '.join(filter(None,[values['phone'],values['alt']]))
                for row in sources:
                    change_cells(row,{5:values['name'],6:values['name'],9:values['street'],10:None,11:values['postcode'],
                                      12:values['city'],13:values['nip'],14:values['phone'],15:values['alt'],18:values['pos']})
                for rows in regional.values():
                    for row in rows:
                        change_cells(row,{2:values['name'],5:full,6:values['nip'],7:phones,9:values['pos']})
                for row in system_rows:
                    change_cells(row,{1:values['name'],3:values['city'],8:values['pos']})
                if not system_rows and values['pos'] and not ambiguous_system:
                    insert_after(systems,systems.max_row,list(map(spreadsheet_value,[
                        None,values['name'],None,values['city'],None,None,None,None,values['pos'],members[0]['rep']])))
                for row in period_rows:
                    change_cells(row,{3:values['name'],4:values['city'],5:full,6:values['phone'],7:values['pos']})
                updated={**members[0],**{key:values[key] for key in ('name','city','phone','alt','nip','pos')},'address':full}
                update_call_sheet(book,members,updated)
                for c in members:
                    c.update({key:updated[key] for key in ('name','city','phone','alt','nip','pos','address')})
        route_summary(book,operations,old_max)
        for c in clients:
            if op=='add' and c is updated:continue
            for r in c.get('routes',[]):
                position=r.get('position')
                changes=operations.get((r['rep'],r['day']))
                if changes and isinstance(position,int):
                    r['position']=move_position(position,*changes)
        encoded=json.dumps(clients,ensure_ascii=False).replace('<','\\u003c')
        self.commit(document[:match.start(2)]+encoded+document[match.end(2):],book,removed)
        return {'operation':op,'id':updated['id'] if updated else command['id'],'removed':removed}
