const fs = require('fs');
try {
    const content = fs.readFileSync('phongcach_config.json', 'utf8'); // Try utf8 first
    console.log(content);
} catch (e) {
    try {
        const content = fs.readFileSync('phongcach_config.json', 'utf16le'); // Try utf16le
        console.log(content);
    } catch (e2) {
        console.error(e2);
    }
}
