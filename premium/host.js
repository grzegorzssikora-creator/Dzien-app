/* Host the Premium Plus views and workbook tools inside the Dzień navigation. */
(() => {
  const script = document.currentScript;
  const workerUrl = new URL('worker.js', script.src);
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
    if (!response.ok) return;
    const blob = await response.blob();
    const name = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || fallback;
    const file = new File([blob], name, {type: blob.type});
    if (navigator.canShare?.({files: [file]})) {
      try { await navigator.share({files: [file], title: name}); return; } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function frameScript() {
    window.fetch = window.parent.DzienPremium.fetch;
    window.premiumNavigate = path => window.parent.DzienPremium.navigate(path);
    window.premiumReload = () => window.parent.DzienPremium.navigate();
    document.addEventListener('click', event => {
      const link = event.target.closest('a[href]');
      const path = link?.getAttribute('href') || '';
      if (/^\/\?/.test(path)) {
        event.preventDefault();
        window.premiumNavigate(path);
      } else if (/^\/(?:.*\.xlsx|pobierz-trasowke)$/.test(path)) {
        event.preventDefault();
        window.parent.DzienPremium.download(path, link.download || 'Trasowka.xlsx');
      }
    });
  }

  async function showFrame() {
    const target = frame;
    const html = await request({type: 'document'});
    if (target !== frame || !target.isConnected) return;
    const palette = `
      html{color-scheme:light}
      :root{color:#22263c;background:#f4f3fa;accent-color:#5f53aa}
      header{background:#24253c!important;color:#fff!important}
      main{background:#f4f3fa}
      button[aria-pressed=true],button.primary{background:#54478f!important;color:#fff!important}
      a{color:#4b3b85}
    `;
    const search = JSON.stringify(frameSearch);
    const prelude = '<style>' + palette + '</style><script>(' + frameScript.toString() + ')();</script>';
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
    const set = text => { if (current === renderId && container.isConnected) container.textContent = text; };
    const open = async () => {
      if (current !== renderId || !container.isConnected) return;
      frame = document.createElement('iframe');
      frame.title = 'Kontakty Premium Plus';
      frame.className = 'premium-panel';
      container.replaceChildren(frame);
      await showFrame();
    };
    try {
      if (await request({type: 'status'})) {
        await open();
        return;
      }
      if (!container.isConnected) return;
      const title = document.createElement('p');
      title.textContent = 'Wczytaj paczkę Premium Plus, aby przenieść klientów, historię rozmów i trasówkę do tej aplikacji.';
      const label = document.createElement('label');
      label.textContent = 'Wybierz paczkę ZIP';
      const input = document.createElement('input');
      input.className = 'inp';
      input.type = 'file';
      input.accept = '.zip,application/zip';
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      label.append(input);
      container.replaceChildren(title, label, status);
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        if (file.size > 40_000_000) { status.textContent = 'Paczka jest za duża.'; return; }
        input.disabled = true;
        status.textContent = 'Przenoszę klientów, historię i trasówkę…';
        try { await request({type: 'import', bytes: await file.arrayBuffer()}); await open(); }
        catch (error) {
          input.disabled = false;
          input.value = '';
          status.textContent = error.message;
        }
      });
    } catch (error) {
      set(error.message);
    }
  }

  window.DzienPremium = {
    mount, fetch: internalFetch, download, request,
    navigate(path) {
      if (path) frameSearch = new URL(path, location.origin).search;
      showFrame().catch(error => { if (frame) frame.replaceWith(document.createTextNode(error.message)); });
    },
  };
})();
