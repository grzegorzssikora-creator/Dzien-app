// Po `npx cap add android`: uprawnienia (alarmy, powiadomienia, kontakty, mikrofon, lokalizacja) i zapytanie o usługę rozpoznawania mowy.
const fs = require('fs');
const path = 'android/app/src/main/AndroidManifest.xml';
let xml = fs.readFileSync(path, 'utf8');
const perms = [
  'android.permission.INTERNET',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.READ_CONTACTS',
  'android.permission.WRITE_CONTACTS', // wtyczka kontaktów wymaga pary odczyt+zapis, inaczej zawsze zgłasza brak zgody
  'android.permission.RECORD_AUDIO',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION'
];
const add = perms.filter(p => !xml.includes(`"${p}"`)).map(p => `    <uses-permission android:name="${p}" />`).join('\n');
const queries = xml.includes('android.speech.RecognitionService') ? '' : `
    <queries>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
    </queries>`;
xml = xml.replace(/<\/manifest>\s*$/, `${add}\n${queries}\n</manifest>\n`);
fs.writeFileSync(path, xml);
console.log('AndroidManifest.xml: dodano uprawnienia');
