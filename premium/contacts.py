from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
import re
import sqlite3

DB = Path(os.environ.get('PREMIUM_DB', Path(__file__).with_name('history.sqlite3')))
CALLBACK = 'Oddzwonić'
PROMOTION = 'Ustalić promocję'
PROMOTIONS = {'2× więcej punktów', 'Promocja w aplikacji', 'Inna promocja'}
OUTCOMES = {
    CALLBACK,
    'Rozmowa kontrolna – wszystko OK', 'Klient zgłosił prośbę',
    'Klient zgłosił uwagi lub problem', 'Nie odebrał',
    'Skontaktowano się – inne ustalenia', 'Wizyta odbyta', 'Wizyta nieudana',
}
SHIPMENT = 'Dosłać karty z formularzami'
OFFICE_ITEMS = {SHIPMENT, 'Plakat z bonami', 'Plakat 500+', 'Plakat przelicznikowy', 'Terminal', 'Tablet', 'Plakat aplikacji', 'Ulotki aplikacji'}
OFFICE_TASKS = OFFICE_ITEMS | {
    'Odebrać formularze', 'Wysłać kuriera po formularze', 'Dosłać karty', 'Dosłać formularze z kartami',
}
TASKS = OFFICE_TASKS | {CALLBACK, PROMOTION, 'Ustalić kwestię bonów'}

@contextmanager
def connection():
    with closing(sqlite3.connect(DB, timeout=10)) as db, db:
        yield db

def init():
    with connection() as db:
        db.execute('CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS dismissed_missed (id TEXT PRIMARY KEY)')
        db.execute('CREATE TABLE IF NOT EXISTS revision (value INTEGER NOT NULL)')
        db.execute('INSERT INTO revision SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM revision)')

def snapshot(db):
    revision, = db.execute('SELECT value FROM revision').fetchone()
    entries = [json.loads(payload) for payload, in db.execute('SELECT payload FROM entries ORDER BY rowid')]
    dismissed = [entry_id for entry_id, in db.execute('SELECT id FROM dismissed_missed')]
    return {'revision': revision, 'entries': entries, 'dismissed': dismissed}

def history():
    with connection() as db:
        db.execute('BEGIN')
        return snapshot(db)

def validate(entry, client_ids):
    if (type(entry['client']) is not int or entry['client'] not in client_ids
        or not re.fullmatch(r'[A-Za-z0-9_-]{1,100}', entry['id'])
        or entry['channel'] not in ('Telefon', 'Czat', 'Inny', 'Wizyta')
        or entry['outcome'] not in OUTCOMES
        or (entry['outcome'] == CALLBACK and entry['channel'] != 'Telefon')
        or not isinstance(entry['note'], str) or len(entry['note']) > 20000
        or not isinstance(entry.get('subject', ''), str) or len(entry.get('subject', '')) > 140
        or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', entry['when'])
        or type(entry['tasks']) is not list or len(entry['tasks']) > 12):
        raise ValueError('Nieprawidłowy wpis')
    datetime.fromisoformat(entry['when'])
    follow_up = entry.get('followUp', '')
    if follow_up != '':
        if entry['channel'] != 'Telefon' or entry['outcome'] not in ('Nie odebrał', CALLBACK):
            raise ValueError('Termin dotyczy ponownego telefonu')
        if not isinstance(follow_up, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', follow_up):
            raise ValueError('Nieprawidłowy termin telefonu')
        date.fromisoformat(follow_up)

    if entry['due'] != '':
        date.fromisoformat(entry['due'])
    for task in entry['tasks']:
        if 'due' in task and task['due'] != '':
            date.fromisoformat(task['due'])
        if 'pickup' in task:
            pickup = date.fromisoformat(task['pickup'])
            if task['name'] not in ('Wysłać kuriera po formularze','Odebrać formularze') or (
                    task.get('due') != (pickup-timedelta(days=1)).isoformat()):
                raise ValueError('Nieprawidłowy termin odbioru formularzy.')
        if task['name'] not in TASKS or type(task['done']) is not bool:
            raise ValueError('Nieprawidłowe zadanie')
        if 'officeSent' in task and (task['name'] not in OFFICE_TASKS or type(task['officeSent']) is not bool):
            raise ValueError('Nieprawidłowy stan zadania dla biura')
        if 'quantity' in task and (task['name'] not in OFFICE_ITEMS or type(task['quantity']) is not int
                                   or not 1 <= task['quantity'] <= 2**53-1):
            raise ValueError('Nieprawidłowa ilość do wysyłki')
        if 'promotion' in task and (task['name'] != PROMOTION or task['promotion'] not in PROMOTIONS):
            raise ValueError('Nieprawidłowa promocja')

def update_dismissed(db, ids, dismissed):
    if (type(ids) is not list or type(dismissed) is not bool
        or any(not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,100}', value) for value in ids)):
        raise ValueError('Nieprawidłowa kolejka połączeń')
    if dismissed:
        db.executemany(
            """INSERT OR IGNORE INTO dismissed_missed
               SELECT id FROM entries WHERE id = ?
                 AND json_extract(payload,'$.channel') = 'Telefon'
                 AND json_extract(payload,'$.outcome') = 'Nie odebrał'""",
            ((entry_id,) for entry_id in ids),
        )
    else:
        db.executemany('DELETE FROM dismissed_missed WHERE id = ?', ((entry_id,) for entry_id in ids))

def same_contact(first, second):
    fields = ('client', 'when', 'channel', 'outcome', 'note', 'subject', 'due', 'followUp', 'tasks')
    return all(first.get(key, '') == second.get(key, '') for key in fields)

def duplicate_contact(db, entry):
    rows = db.execute(
        """SELECT payload FROM entries
           WHERE json_extract(payload,'$.client') = ? AND json_extract(payload,'$.when') = ?""",
        (entry['client'], entry['when']),
    )
    return any(same_contact(entry, json.loads(payload)) for payload, in rows)

def change(command, client_ids):
    operation = command['operation']
    with connection() as db:
        db.execute('BEGIN IMMEDIATE')
        if operation in ('add', 'import'):
            entries = [command['entry']] if operation == 'add' else command['entries']
            before = db.total_changes
            for entry in entries:
                validate(entry, client_ids)
                if operation == 'add' and duplicate_contact(db, entry):
                    continue
                db.execute('INSERT OR IGNORE INTO entries VALUES (?, ?)', (entry['id'], json.dumps(entry)))
            added = db.total_changes - before
            if operation == 'import':
                update_dismissed(db, command.get('dismissed', []), True)
            changed = db.total_changes > before
        elif operation == 'dismiss':
            before = db.total_changes
            update_dismissed(db, command['ids'], command['dismissed'])
            added = 0
            changed = db.total_changes > before
        elif operation == 'edit':
            row = db.execute('SELECT payload FROM entries WHERE id = ?', (command['id'],)).fetchone()
            if not row:
                raise ValueError('Brak wpisu')
            original = json.loads(row[0])
            updated = {**original, **{key: command['fields'][key] for key in ('subject','note','when','outcome')}}
            if 'followUp' in command['fields']:
                updated['followUp'] = command['fields']['followUp']
            if updated['outcome'] not in ('Nie odebrał', CALLBACK):
                updated.pop('followUp', None)
            if (updated['outcome'] == CALLBACK and updated['channel'] == 'Telefon'
                and (original['outcome'] != CALLBACK or original.get('followUp', '') != updated.get('followUp', ''))):
                due = updated.get('followUp', '')
                tasks = [{**task, 'due': due} if task['name'] == CALLBACK and not task['done'] else task
                         for task in original['tasks']]
                if original['outcome'] != CALLBACK and not any(task['name'] == CALLBACK and not task['done'] for task in tasks):
                    tasks.append({'name': CALLBACK, 'done': False, 'due': due})
                updated['tasks'] = tasks
            validate(updated, client_ids)
            changed = updated != original
            if changed:
                db.execute('UPDATE entries SET payload = ? WHERE id = ?', (json.dumps(updated),updated['id']))
            added = 0
        elif operation == 'office-sent':
            items = command['items']
            if not isinstance(items, list) or not items or len(items) > 5000:
                raise ValueError('Nieprawidłowa lista zadań dla biura')
            updates = {}
            changed = False
            for item in items:
                entry_id, index, previous = item['id'], item['index'], item['previous']
                if type(index) is not int or index < 0:
                    raise ValueError('Nieprawidłowe zadanie dla biura')
                if entry_id not in updates:
                    row = db.execute('SELECT payload FROM entries WHERE id = ?', (entry_id,)).fetchone()
                    if not row:
                        raise ValueError('Zadania w raporcie uległy zmianie')
                    updates[entry_id] = json.loads(row[0])
                task = updates[entry_id]['tasks'][index]
                if task['name'] not in OFFICE_TASKS or task['done']:
                    raise ValueError('Zadania w raporcie uległy zmianie')
                sent = {**previous, 'officeSent': True}
                if task == sent:
                    continue
                if task != previous:
                    raise ValueError('Zadania w raporcie uległy zmianie')
                updates[entry_id]['tasks'][index] = sent
                changed = True
            if changed:
                for entry in updates.values():
                    validate(entry, client_ids)
                    db.execute('UPDATE entries SET payload = ? WHERE id = ?', (json.dumps(entry), entry['id']))
            added = 0
        elif operation in ('task','edit-task','delete-task'):
            row = db.execute('SELECT payload FROM entries WHERE id = ?', (command['id'],)).fetchone()
            index = command['index']
            if not row or type(index) is not int or index < 0:
                raise ValueError('Nieprawidłowe zadanie')
            entry = json.loads(row[0])
            old = entry['tasks'][index]
            if 'previous' in command and command['previous'] != old:
                raise ValueError('Zadanie zostało zmienione na innym urządzeniu')
            if operation == 'delete-task':
                del entry['tasks'][index]
                if not entry['tasks']:
                    entry['due'] = ''
                changed = True
            else:
                if operation == 'task':
                    updated = {**old, 'done': command['done']}
                else:
                    fields = command['fields']
                    updated = {'name':fields['name'],'due':fields['due'],'done':old['done']}
                    if 'pickup' in fields:
                        updated['pickup'] = fields['pickup']
                    if 'quantity' in fields:
                        updated['quantity'] = fields['quantity']
                    if old.get('officeSent') and updated['name'] == old['name']:
                        updated['officeSent'] = True
                    if 'promotion' in fields:
                        updated['promotion'] = fields['promotion']
                entry['tasks'][index] = updated
                changed = old != updated
            validate(entry, client_ids)
            if changed:
                db.execute('UPDATE entries SET payload = ? WHERE id = ?', (json.dumps(entry), entry['id']))
            added = 0
        else:
            raise ValueError('Nieznana operacja')
        if changed:
            db.execute('UPDATE revision SET value = value + 1')
        return {**snapshot(db), 'added': added}
