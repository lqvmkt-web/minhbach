const fs = require('fs');

try {
    let content = fs.readFileSync('tydo_config.json', 'utf16le');
    if (content.charCodeAt(0) === 0xFEFF) {
        content = content.slice(1);
    }
    const json = JSON.parse(content);

    const config = json.result;

    const envContent = `VITE_FIREBASE_API_KEY=${config.apiKey}
VITE_FIREBASE_AUTH_DOMAIN=${config.authDomain}
VITE_FIREBASE_PROJECT_ID=${config.projectId}
VITE_FIREBASE_STORAGE_BUCKET=${config.storageBucket}
VITE_FIREBASE_MESSAGING_SENDER_ID=${config.messagingSenderId}
VITE_FIREBASE_APP_ID=${config.appId}
VITE_APP_TITLE="Tydo Billiards"
`;

    fs.writeFileSync('.env.tydo', envContent);
    console.log('Successfully created .env.tydo');

} catch (e) {
    console.error('Error:', e);
}
