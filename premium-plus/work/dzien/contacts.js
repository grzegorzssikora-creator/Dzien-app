async function refreshPremiumClients() {
  const button = $('premiumSync');
  if (button) button.disabled = true;
  try {
    const response = await fetch('/api/dzien/clients', {cache: 'no-store'});
    if (!response.ok) throw new Error('Kartoteka jest niedostępna');
    const {clients, fieldClients} = await response.json();
    const existing = new Map(S.clients.filter(client => client.premiumId).map(client => [client.premiumId, client]));
    for (const contact of clients) {
      let client = existing.get(contact.id);
      if (!client) {
        client = {id: uid('client'), premiumId: contact.id};
        S.clients.push(client);
      }
      Object.assign(client, {
        name: contact.name, street: contact.address, city: contact.city,
        phone: contact.phone, nip: contact.nip, industry: contact.package,
      });
    }
    for (const {kind, reminder, ...data} of fieldClients) {
      let client = S.clients.find(item => item.id === data.id);
      if (!client) {
        client = {id: data.id};
        S.clients.push(client);
      }
      Object.assign(client, data, {routeKind: kind, routeReminder: reminder});
      if (reminder && !S.visits.some(visit => visit.clientId === data.id && visit.reminderDateTime === reminder)
          && !S.quickReminders.some(item => item.id === 'route-' + data.id)) {
        S.quickReminders.push({
          id: 'route-' + data.id, target: data.name, phone: data.phone, category: '🔄 Spotkanie / Wrócić', rawTarget: data.name,
          reminderDateTime: reminder, reminderPriority: 'normal', reminderCompleted: false,
        });
      }
    }
    save();
    render();
    toast('Zaktualizowano kartotekę Premium Plus.');
  } catch {
    toast('Kartoteka Premium Plus jest chwilowo niedostępna.');
  } finally {
    if (button) button.disabled = false;
  }
}

async function writeFieldClient(client) {
  const keys = ['id', 'name', 'contact', 'phone', 'street', 'postal', 'city', 'nip',
    'coords', 'reminder', 'kind'];
  return sendFieldClient(Object.fromEntries(keys.map(key => [key, String(client[key] ?? '')])));
}

async function sendFieldClient(body) {
  const response = await fetch('/api/dzien/field-client', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.saved) throw new Error(result.error || 'Nie udało się zapisać klienta w trasówce.');
}
