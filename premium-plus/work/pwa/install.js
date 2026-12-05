const installButton = document.getElementById('install-app');
let installPrompt;

window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
});

installButton.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    installButton.hidden = true;
    try {
        await prompt.prompt();
    } catch (error) {
        console.warn('Nie udało się otworzyć instalatora.', error);
    }
});

window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installButton.hidden = true;
});

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/worker.js').catch(error => {
        console.warn('Rejestracja aplikacji jest niedostępna.', error);
    });
}
