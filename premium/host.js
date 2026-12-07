/* Host the Premium Plus views and workbook tools inside the Dzień navigation. */
(() => {
  const script = document.currentScript;
  const workerUrl = new URL('worker.js', script.src);
  workerUrl.search = new URL(script.src).search;
  const phoneUpdate = new URLSearchParams(location.hash.slice(1));
  let pendingPhones = phoneUpdate.has('uzupelnij-telefon');
  let worker;
  let requestId = 0;
  let frame;
  let frameSearch = '';
  let renderId = 0;
  const pending = new Map();

  function request(command) {
    if (!worker) {
      worker = new Worker(workerUrl);
      worker.onmessage = ({data}) => {
        const handler = pending.get(data.id);
        if (!handler) return;
        pending.delete(data.id);
        if (data.error) handler.reject(new Error(data.error));
        else handler.resolve(data.value);
      };
      worker.onerror = () => {
        for (const handler of pending.values()) handler.reject(new Error('Nie udało się uruchomić modułu w tej przeglądarce.'));
        pending.clear();
        worker.terminate();
        worker = undefined;
      };
    }
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      pending.set(id, {resolve, reject});
      worker.postMessage({id, ...command});
    });
  }

  function internalFetch(input, init = {}) {
    const path = String(input);
    if (!/^\/(?:api\/|trasowka\.xlsx(?:$|\?)|pobierz-trasowke(?:$|\?)|(?:raport-aktualnosci|plan-okresowki)\.xlsx(?:$|\?))/.test(path)) {
      return Promise.resolve(new Response('Niedostępny plik', {status: 404}));
    }
    return request({type: 'request', path, method: init.method || 'GET', body: init.body}).then(result => {
      const bytes = Uint8Array.from(atob(result.body), char => char.charCodeAt(0));
      return new Response(bytes, {status: result.status, headers: result.headers});
    });
  }

  async function download(path, fallback) {
    const response = await internalFetch(path);
    if (!response.ok) throw new Error('Nie udało się odczytać trasówki.');
    const blob = await response.blob();
    const name = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || fallback;
    if (!blob.size || !blob.type.includes('spreadsheetml')) throw new Error('Trasówka nie jest dostępnym plikiem Excel.');
    return new File([blob], name, {type: blob.type});
  }

  function bindSwipeBack(doc, back) {
    let start;
    const windowForDocument = doc.defaultView;
    doc.addEventListener('touchstart', event => {
      start = undefined;
      if (event.touches.length !== 1) return;
      if (event.target.closest?.('input, textarea, select, [contenteditable], [role="slider"]')) return;
      for (let element = event.target; element; element = element.parentElement) {
        const overflow = windowForDocument.getComputedStyle(element).overflowX;
        if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth + 2) return;
      }
      const touch = event.touches[0];
      start = {x: touch.clientX, y: touch.clientY, time: event.timeStamp, id: touch.identifier};
    }, {passive: true});
    doc.addEventListener('touchmove', event => {
      if (!start) return;
      if (event.touches.length !== 1) { start = undefined; return; }
      const touch = event.touches[0];
      if (touch.identifier !== start.id) { start = undefined; return; }
      const left = start.x - touch.clientX;
      const vertical = Math.abs(start.y - touch.clientY);
      if (vertical > 24 && vertical > Math.abs(left)) { start = undefined; return; }
      if (left > 6 && left > 1.5 * vertical && event.cancelable) event.preventDefault();
    }, {passive: false});
    doc.addEventListener('touchcancel', () => { start = undefined; }, {passive: true});
    doc.addEventListener('touchend', event => {
      const first = start;
      start = undefined;
      if (!first || event.touches.length || event.timeStamp - first.time > 1200) return;
      const touch = Array.from(event.changedTouches).find(item => item.identifier === first.id);
      if (!touch) return;
      const left = first.x - touch.clientX;
      const vertical = Math.abs(first.y - touch.clientY);
      if (left >= 54 && left > 1.5 * vertical) back();
    }, {passive: true});
  }

  function frameScript() {
    window.fetch = window.parent.DzienPremium.fetch;
    window.premiumLocalStore = true;
    window.premiumNavigate = path => window.parent.DzienPremium.navigate(path);
    window.premiumReload = () => window.parent.DzienPremium.navigate();
    const premiumCloud = window.parent.DzienPremium;
    document.addEventListener('DOMContentLoaded',() => {
      document.getElementById('premium-cloud-status').textContent = premiumCloud.cloudStatus;
      document.getElementById('premium-cloud-sync').onclick = () => premiumCloud.syncAccount(true);
    },{once:true});
    window.parent.DzienPremium.bindSwipeBack(document, () => window.parent.DzienPremium.swipeBack());
    const armBack = () => window.parent.DzienPremium.armBack?.();
    document.addEventListener('pointerup', armBack, true);
    document.addEventListener('click', event => {
      armBack();
      const link = event.target.closest('a[href]');
      const path = link?.getAttribute('href') || '';
      if (/^\/\?/.test(path)) {
        event.preventDefault();
        window.premiumNavigate(path);
      } else if (path === '/pobierz-trasowke') {
        event.preventDefault();
        const actions = document.getElementById('workbook-actions');
        if (actions.getAttribute('aria-busy') === 'true') return;
        const status = document.getElementById('workbook-status');
        const save = document.getElementById('workbook-save');
        const share = document.getElementById('workbook-share');
        const parent = window.parent;
        link.setAttribute('aria-busy','true');
        actions.setAttribute('aria-busy','true');
        actions.hidden = false;
        save.hidden = share.hidden = true;
        status.textContent = 'Przygotowuję trasówkę Excel…';
        save.textContent = 'Zapisz trasówkę XLSX';
        share.textContent = 'Udostępnij trasówkę';
        share.onclick = null;
        const oldUrl = save.getAttribute('href');
        if (oldUrl?.startsWith('blob:')) parent.URL.revokeObjectURL(oldUrl);
        save.removeAttribute('href');
        parent.DzienPremium.download(path,'Trasowka.xlsx').then(file => {
          const url = parent.URL.createObjectURL(file);
          save.href = url;
          save.download = file.name;
          window.addEventListener('pagehide',() => parent.URL.revokeObjectURL(url),{once:true});
          const saveDownload = () => {
            const anchor = parent.document.createElement('a');
            anchor.href = url;
            anchor.download = file.name;
            anchor.hidden = true;
            parent.document.body.append(anchor);
            anchor.click();
            anchor.remove();
          };
          const canShare = parent.navigator.share && parent.navigator.canShare?.({files:[file]});
          const native = parent.Capacitor?.isNativePlatform?.();
          const plugins = native ? parent.Capacitor.Plugins : null;
          const nativeShare = plugins?.Filesystem?.writeFile && plugins?.Share?.share;
          save.hidden = false;
          share.hidden = !(canShare || nativeShare);
          const shareWorkbook = async () => {
            try {
              if (canShare) {
                try { await parent.navigator.share({files:[file],title:file.name}); return; }
                catch (error) { if (error.name === 'AbortError' || !nativeShare) throw error; }
              }
              const data = await new Promise((resolve,reject) => {
                const reader = new parent.FileReader();
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = reject;
                reader.readAsDataURL(file);
              });
              const saved = await plugins.Filesystem.writeFile({path:file.name,data,directory:'CACHE'});
              await plugins.Share.share({title:file.name,files:[saved.uri]});
            } catch (error) {
              if (error.name !== 'AbortError') {
                status.textContent = 'Nie udało się otworzyć menu systemowego. Spróbuj pobrać plik bezpośrednio.';
                return false;
              }
            }
          };
          const touch = parent.matchMedia('(pointer: coarse)').matches;
          const useSystemMenu = (native || touch) && (canShare || nativeShare);
          const standalone = parent.matchMedia('(display-mode: standalone)').matches || parent.navigator.standalone;
          const showSaveDialog = () => {
            const doc = parent.document;
            const dialog = doc.createElement('dialog');
            dialog.style.cssText = 'max-width:min(28rem,90vw);border:1px solid var(--line);border-radius:1rem;padding:1rem;background:var(--card);color:var(--ink)';
            const title = doc.createElement('h2');
            title.textContent = 'Zapisz trasówkę XLSX';
            title.id = 'route-save-title';
            dialog.setAttribute('aria-labelledby',title.id);
            const downloadLink = doc.createElement('a');
            downloadLink.href = url;
            downloadLink.download = file.name;
            downloadLink.textContent = 'Pobierz plik XLSX';
            downloadLink.style.cssText = 'display:block;padding:.75rem;color:inherit';
            const message = doc.createElement('p');
            message.setAttribute('role','status');
            const shareButton = doc.createElement('button');
            shareButton.textContent = 'Otwórz menu systemowe';
            shareButton.hidden = !useSystemMenu;
            shareButton.onclick = async () => {
              message.textContent = '';
              if (await shareWorkbook() === false) message.textContent = status.textContent;
            };
            const close = doc.createElement('button');
            close.textContent = 'Zamknij';
            close.onclick = () => dialog.close();
            dialog.append(title,shareButton,downloadLink,message,close);
            dialog.addEventListener('close',() => {
              dialog.remove();
              save.focus();
            },{once:true});
            window.addEventListener('pagehide',() => dialog.remove(),{once:true});
            doc.body.append(dialog);
            dialog.showModal();
          };
          if (useSystemMenu) share.textContent = 'Pobierz plik bezpośrednio';
          save.onclick = event => {
            event.preventDefault();
            if (standalone) showSaveDialog();
            else if (useSystemMenu) shareWorkbook();
            else saveDownload();
          };
          share.onclick = useSystemMenu ? saveDownload : shareWorkbook;
          status.textContent = useSystemMenu && !standalone
            ? 'Wybierz, gdzie zapisać trasówkę, w menu systemowym.'
            : 'Trasówka gotowa do zapisania.';
          if (!standalone && !canShare && !native && !touch) save.click();
        }).catch(error => {
          status.textContent = error.message || 'Nie udało się przygotować trasówki. Spróbuj ponownie.';
        }).finally(() => {
          link.removeAttribute('aria-busy');
          actions.removeAttribute('aria-busy');
        });

      }
    });
  }

  function premiumTheme() {
    const theme = getComputedStyle(document.documentElement);
    const keys = ['bg', 'card', 'ink', 'mute', 'line', 'soft', 'lilac', 'sun', 'tomato', 'on'];
    return [
      ...keys.map(key => ['--dzien-' + key, theme.getPropertyValue('--' + key).trim()]),
      ['--dzien-scheme', theme.colorScheme === 'dark' ? 'dark' : 'light'],
    ];
  }
  let cloudSyncing = false;
  let cloudTimer;
  let cloudStatus = '';
  function showCloudStatus(text) {
    cloudStatus = text;
    const field = frame?.contentDocument?.getElementById('premium-cloud-status');
    if (field) field.textContent = text;
  }
  async function syncAccount(explicit = false) {
    if (cloudSyncing) return false;
    const currentFrame = frame?.isConnected ? frame : null;
    if (currentFrame?.contentWindow.premiumCanSync?.() === false) {
      if (explicit) showCloudStatus('Zamknij kartę klienta lub formularz przed synchronizacją.');
      return false;
    }
    cloudSyncing = true;
    try {
      const account = await window.DzienPremium.account?.();
      if (!account) {
        if (explicit) showCloudStatus('Zaloguj się do Dnia, aby synchronizować Premium Plus.');
        return false;
      }
      const state = await request({type:'cloud-state'});
      const {binding,bytes,digest} = state;
      if (binding && binding.uid !== account.uid && bytes) {
        showCloudStatus('Ta kartoteka jest przypisana do innego konta Dnia.');
        return false;
      }
      if (!explicit && bytes && !binding) {
        showCloudStatus('Aby połączyć tę kartotekę z kontem, wybierz „Synchronizuj Premium Plus”.');
        return false;
      }
      const remote = await account.read();
      if (!account.active()) return false;
      const bind = (revision,hash) => ({uid:account.uid,revision,digest:hash});
      if (remote?.digest === digest) {
        if (binding?.revision !== remote.revision) {
          await request({type:'cloud-bind',binding:bind(remote.revision,digest)});
        }
      } else if (remote && (!bytes || (binding && binding.digest === digest))) {
        if (currentFrame?.contentWindow.premiumCanSync?.() === false) return false;
        currentFrame?.contentWindow.premiumPreserveSyncView?.();
        await request({type:'cloud-restore',bytes:remote.bytes,expectedDigest:digest,
          binding:bind(remote.revision,remote.digest)});
        showCloudStatus('Pobrano kartotekę Premium Plus z konta Dnia.');
        if (currentFrame?.isConnected && currentFrame === frame) await showFrame();
        return true;
      } else if (bytes && ((!remote && explicit && !binding) ||
          (remote && binding && binding.revision === remote.revision))) {
        const revision = await account.write(remote?.revision || 0,state);
        await request({type:'cloud-bind',binding:bind(revision,digest)});
      } else if (bytes) {
        showCloudStatus('Różne wersje kartoteki w chmurze i na tym urządzeniu. Dane na obu urządzeniach zostały zachowane.');
        return false;
      } else return false;
      showCloudStatus('Premium Plus jest zsynchronizowane z kontem Dnia.');
    } catch (error) {
      showCloudStatus(error.code === 'permission-denied' ?
        'Chmura Premium Plus nie jest jeszcze skonfigurowana.' :
        error.message || 'Nie udało się połączyć Premium Plus z chmurą.');
    } finally { cloudSyncing = false; }
    return false;
  }
  function scheduleCloudSync() {
    clearInterval(cloudTimer);
    cloudTimer = setInterval(() => {
      if (frame?.isConnected && !document.hidden) syncAccount();
      else clearInterval(cloudTimer);
    }, 30000);
  }
  window.addEventListener('online',() => { if (frame?.isConnected) syncAccount(); });
  document.addEventListener('visibilitychange',() => {
    if (!document.hidden && frame?.isConnected) syncAccount();
  });

  function syncTheme() {
    const root = frame?.contentDocument?.documentElement;
    if (!root || !frame.isConnected) return;
    for (const [name, value] of premiumTheme()) root.style.setProperty(name, value);
  }

  async function showFrame() {
    const target = frame;
    const html = await request({type: 'document'});
    if (target !== frame || !target.isConnected) return;
    const theme = premiumTheme().map(([name, value]) => name + ':' + value).join(';');
    const palette = `
      :root{${theme}}
      header{padding-block:6px}
      header h1{display:none}
      .report-only header,.report-only footer{display:none!important}
      .report-only main{padding-block:0;max-width:none}
      .report-only #report-view{margin:0;border-radius:0}
      #client-name{scroll-margin-block-start:12px}
    `;
    const search = JSON.stringify(frameSearch);
    const prelude = '<style>html{overscroll-behavior-x:none}' + palette + '</style><script>(' + frameScript.toString() + ')();</script>';
    target.srcdoc = html.replace('<script id="data"', match => prelude + match)
      .replace('data-sync="off"', 'data-sync="on"')
      .replaceAll('location.search', search)
      .replaceAll('location.assign(', 'window.premiumNavigate(')
      .replaceAll('location.reload()', 'window.premiumReload()');
  }
  async function mount(container) {
    if (!container || container.dataset.mounted) return;
    container.dataset.mounted = 'true';
    const current = ++renderId;
    const set = text => {
      if (current !== renderId || !container.isConnected) return;
      container.classList.remove('module-ready');
      container.textContent = text;
    };
    const showPhoneUpdate = () => {
      const phone = phoneUpdate.get('uzupelnij-telefon');
      const name = phoneUpdate.get('klient');
      const cities = phoneUpdate.getAll('punkt');
      const card = document.createElement('section');
      card.className = 'card';
      card.style.padding = '16px';
      const title = document.createElement('h2');
      title.textContent = 'Uzupełnij telefon w Premium Plus';
      const details = document.createElement('p');
      details.textContent = [name, phone, cities.join(', ')].filter(Boolean).join(' · ');
      const status = document.createElement('p');
      status.setAttribute('role','status');
      const save = document.createElement('button');
      save.className = 'btn btn-primary';
      save.textContent = 'Zapisz w Premium Plus i trasówce';
      const cancel = document.createElement('button');
      cancel.className = 'btn btn-soft';
      cancel.textContent = 'Anuluj';
      async function finish() {
        pendingPhones = false;
        const url = new URL(location.href);
        if (url.hash.includes('uzupelnij-telefon')) {
          url.hash = '';
          history.replaceState(history.state,'',url);
        }
        await open();
      }
      cancel.onclick = finish;
      save.onclick = async () => {
        save.disabled = cancel.disabled = true;
        status.textContent = 'Zapisuję numer…';
        try {
          const versionResponse = await internalFetch('/api/catalog');
          if (!versionResponse.ok) throw new Error('Nie można odczytać kartoteki.');
          const {version} = await versionResponse.json();
          const response = await internalFetch('/api/catalog',{method:'POST',
            body:JSON.stringify({operation:'fill-phones',version,name,cities,phone})});
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Nie udało się zapisać telefonu.');
          sessionStorage.setItem('premium-plus-catalog-notice','Zapisano telefon dla '+result.count+' punktów i zaktualizowano trasówkę.');
          await finish();
        } catch (error) {
          status.textContent = error.message;
          save.disabled = cancel.disabled = false;
        }
      };
      card.append(title,details,save,cancel,status);
      container.replaceChildren(card);
    };
    const open = async () => {
      if (current !== renderId || !container.isConnected) return;
      frame = document.createElement('iframe');
      frame.title = 'Kontakty Premium Plus';
      frame.className = 'premium-panel';
      container.classList.add('module-ready');
      container.replaceChildren(frame);
      await showFrame();
      scheduleCloudSync();
    };
    try {
      if (await request({type: 'status'})) {
        if (pendingPhones) showPhoneUpdate();
        else { await open(); syncAccount(); }
        return;
      }
      if (await syncAccount()) { await open(); return; }
      if (!container.isConnected) return;
      const card = document.createElement('div');
      card.className = 'card';
      card.style.padding = '16px';
      const title = document.createElement('h2');
      title.textContent = 'Import danych na tym urządzeniu';
      title.style.marginTop = '0';
      const instructions = document.createElement('p');
      instructions.textContent = 'Pobierz plik Kontakty-Premium-Plus-caly-projekt.zip na telefon. Następnie wybierz go z folderu Pobrane. Zrób to raz, bez rozpakowywania.';
      const label = document.createElement('label');
      label.textContent = 'Wybierz zapisany plik ZIP';
      const input = document.createElement('input');
      input.className = 'inp';
      input.type = 'file';
      // Some Android providers label ZIP files application/octet-stream or
      // application/x-zip-compressed. Check the contents after choosing.
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      label.append(input);
      card.append(title, instructions, label, status);
      container.replaceChildren(card);
      input.addEventListener('cancel', () => {
        status.textContent = 'Nie wybrano pliku. Poszukaj paczki ZIP w folderze Pobrane.';
      });
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          if (file.size > 40_000_000) throw new Error('Paczka przekracza 40 MB.');
          input.disabled = true;
          status.textContent = 'Odczytuję plik „' + file.name + '”…';
          const bytes = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer()
            : await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(new Error('Android nie udostępnił pliku. Zapisz go w folderze Pobrane i wybierz ponownie.'));
              reader.readAsArrayBuffer(file);
            });
          const signature = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
          if (signature[0] !== 80 || signature[1] !== 75) {
            throw new Error('Wybierz oryginalną paczkę ZIP. Plik Excel, APK lub rozpakowany folder nie zawiera całej historii.');
          }
          status.textContent = 'Przenoszę klientów, historię rozmów i trasówkę…';
          await request({type: 'import', bytes});
          status.textContent = 'Dane zostały wczytane. Otwieram moduł…';
          if (pendingPhones) showPhoneUpdate();
          else await open();
        } catch (error) {
          input.disabled = false;
          input.value = '';
          status.textContent = error.message;
        }
      });
    } catch (error) {
      set(error.message);
    }
  }

  const app = window.DzienPremium ||= {};
  const hadSwipeHandler = Boolean(app.bindSwipeBack);
  Object.assign(app, {
    mount, fetch: internalFetch, download, request, syncAccount, syncTheme, bindSwipeBack,
    back() {
      return !!(frame?.isConnected && frame.contentWindow.premiumInnerBack?.());
    },
    openClient(id) {
      frameSearch = '?klient=' + encodeURIComponent(id);
      if (!frame?.isConnected) return;
      if (frame.contentWindow.premiumOpenClient?.(id)) return;
      showFrame().catch(error => { if (frame) frame.replaceWith(document.createTextNode(error.message)); });
    },
    closeReport() {
      if (frame?.isConnected) frame.contentWindow.premiumCloseReport?.();
    },
    navigate(path) {
      if (path) frameSearch = new URL(path, location.origin).search;
      showFrame().catch(error => { if (frame) frame.replaceWith(document.createTextNode(error.message)); });
    },
  });
  Object.defineProperty(app,'cloudStatus',{get:() => cloudStatus});
  if (!hadSwipeHandler && app.swipeBack) bindSwipeBack(document, app.swipeBack);
  mount(document.getElementById('premiumHost'));
})();
