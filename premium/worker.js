/* The existing Premium Plus workbook and SQLite logic runs in this browser worker. */
importScripts('../vendor/fflate-0.8.2.min.js');
const runtimeBase = new URL('runtime/', self.location.href).href;
const sources = ['serve.py', 'catalog.py', 'contacts.py', 'route_rows.py', 'field_clients.py'];
const wheels = ['openpyxl-3.1.5-py2.py3-none-any.whl', 'et_xmlfile-2.0.0-py3-none-any.whl'];
const catalogFile = 'output/Premium-Plus.html';
const historyFile = 'work/history.sqlite3';
const workbookFile = 'output/Trasowka-Klienci-zaktualizowana.xlsx';
const dataFiles = [catalogFile, historyFile, workbookFile];
const nextIdFile = 'work/history.next-id';
const exportsPattern = /^output\/(?:Plan-okresowki-i-uzupelnienia|Raport-aktualnosci-trasowki)\.xlsx$/;
let database;
let runtime;
let loaded = false;
let moduleText;
let queue = Promise.resolve();

function storage() {
  database ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('dzien-premium-plus', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('module');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return database;
}
async function storedSnapshot(files) {
  const db = await storage();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('module', files ? 'readwrite' : 'readonly');
    const store = tx.objectStore('module');
    const request = files ? store.put(files, 'files') : store.get('files');
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

async function asset(name) {
  const url = new URL(name, self.location.href);
  url.search = self.location.search;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Nie udało się załadować modułu Premium Plus.');
  return new Uint8Array(await response.arrayBuffer());
}

async function python() {
  if (runtime) return runtime;
  importScripts(runtimeBase + 'pyodide.js');
  const py = await loadPyodide({indexURL: runtimeBase});
  await py.loadPackage('sqlite3');
  py.FS.mkdirTree('/premium/work');
  py.FS.mkdirTree('/premium/output');
  await Promise.all([...sources, ...wheels].map(async name => {
    py.FS.writeFile('/premium/work/' + name, await asset(name));
  }));
  py.FS.chdir('/premium');
  await py.runPythonAsync(`
import sys
sys.path.insert(0, '/premium/work')
sys.path.extend(${JSON.stringify(wheels.map(name => '/premium/work/' + name))})
`);
  runtime = py;
  return py;
}
function ensureDataFiles(files) {
  if (!dataFiles.every(name => files[name]?.length)) {
    throw new Error('Paczka powinna zawierać kartotekę Premium Plus, trasówkę XLSX i historię SQLite.');
  }
}
async function loadFiles(files) {
  ensureDataFiles(files);
  const py = await python();
  for (const [name, bytes] of Object.entries(files)) py.FS.writeFile('/premium/' + name, bytes);
  await py.runPythonAsync(await (await fetch('bridge.py')).text());
  loaded = true;
}

async function decodeProject(bytes, keepCatalog = false) {
  const zip = fflate.unzipSync(new Uint8Array(bytes), {
    filter: file => (dataFiles.includes(file.name) || file.name === nextIdFile || exportsPattern.test(file.name)) && file.originalSize <= 20_000_000,
  });
  ensureDataFiles(zip);
  if (zip[nextIdFile] && !/^\d{1,14}$/.test(fflate.strFromU8(zip[nextIdFile]))) delete zip[nextIdFile];
  moduleText ||= fflate.strFromU8(await asset('module.html'));
  const content = fflate.strFromU8(zip[catalogFile]);
  const match = content.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Nie udało się odczytać kartoteki w paczce.');
  const catalog = JSON.parse(match[1]);
  if (!Array.isArray(catalog) || !catalog.every(row => Number.isSafeInteger(row?.id) && typeof row.name === 'string')) {
    throw new Error('Kartoteka w paczce ma nieprawidłowy format.');
  }
  if (!keepCatalog) zip[catalogFile] = fflate.strToU8(moduleText.replace('__CLIENTS__', () => JSON.stringify(catalog).replace(/</g, '\\u003c')));
  return zip;
}
async function importProject(bytes) {
  if (await storedSnapshot()) throw new Error('Premium Plus jest już wczytane. Ponowny import mógłby nadpisać historię.');
  const zip = await decodeProject(bytes);
  await loadFiles(zip);
  await storedSnapshot(zip);
}
async function cloudBinding(binding, files) {
  const db = await storage();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('module',binding ? 'readwrite' : 'readonly');
    const store = tx.objectStore('module');
    const result = binding ? store.put(binding,'cloud-binding') : store.get('cloud-binding');
    if (files) store.put(files,'files');
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
async function cloudArchive(files) {
  if (!files) return {digest:null,bytes:null};
  const items = Object.fromEntries([...dataFiles,nextIdFile].filter(name => files[name]).map(name => [name,files[name]]));
  const bytes = fflate.zipSync(items,{level:3,mtime:new Date(2000,0,1)});
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    value => value.toString(16).padStart(2,'0')).join('');
  return {digest,bytes};
}

async function requireData() {
  if (loaded) return;
  const snapshot = await storedSnapshot();
  if (!snapshot) throw new Error('Najpierw wczytaj plik ZIP Kontaktów Premium Plus.');
  await loadFiles(snapshot);
}
async function snapshot() {
  const before = await storedSnapshot();
  for (const name of dataFiles) before[name] = runtime.FS.readFile('/premium/' + name);
  try {
    before['work/history.next-id'] = runtime.FS.readFile('/premium/work/history.next-id');
  } catch {}
  return before;
}

async function handle(command) {
  if (command.type === 'status') return Boolean(await storedSnapshot());
  if (command.type === 'cloud-state') {
    return {...await cloudArchive(await storedSnapshot()),binding:await cloudBinding()};
  }
  if (command.type === 'cloud-bind') {
    await cloudBinding(command.binding);
    return true;
  }
  if (command.type === 'cloud-restore') {
    const current = await storedSnapshot();
    if ((await cloudArchive(current)).digest !== command.expectedDigest) {
      throw new Error('Dane na tym urządzeniu zmieniły się podczas synchronizacji.');
    }
    const files = await decodeProject(command.bytes,true);
    if ((await cloudArchive(files)).digest !== command.binding.digest) throw new Error('Kopia w chmurze jest uszkodzona.');
    try {
      await loadFiles(files);
      for (const [name, data] of Object.entries(current || {})) {
        if (exportsPattern.test(name)) files[name] = data;
      }
      await cloudBinding(command.binding,files);
    } catch (error) {
      loaded = false;
      throw error;
    }
    return true;
  }
  if (command.type === 'import') return importProject(command.bytes);
  if (command.type === 'export') {
    const files = await storedSnapshot();
    if (!files) throw new Error('Najpierw wczytaj dane Kontaktów Premium Plus.');
    ensureDataFiles(files);
    return fflate.zipSync(files,{level:3});
  }
  await requireData();
  if (command.type === 'document') {
    const saved = runtime.FS.readFile('/premium/' + catalogFile, {encoding: 'utf8'});
    const catalog = saved.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/);
    if (!catalog) throw new Error('Zapisana kartoteka jest niedostępna.');
    moduleText ||= fflate.strFromU8(await asset('module.html'));
    return moduleText.replace('__CLIENTS__', () => catalog[1]);
  }
  if (command.type === 'request') {
    const run = runtime.globals.get('local_request');
    let result;
    try {
      result = JSON.parse(run(command.path, command.method, command.body || ''));
    } finally { run.destroy(); }
    if (command.method === 'POST' && result.status < 300 && command.path !== '/api/report.xlsx') {
      try { await storedSnapshot(await snapshot()); }
      catch (error) {
        loaded = false;
        throw error;
      }
    }
    return result;
  }
  throw new Error('Nieznana operacja Premium Plus.');
}
self.onmessage = ({data}) => {
  queue = queue.then(async () => {
    try { self.postMessage({id: data.id, value: await handle(data)}); }
    catch (error) { self.postMessage({id: data.id, error: 'Premium Plus: ' + error.message}); }
  });
};
