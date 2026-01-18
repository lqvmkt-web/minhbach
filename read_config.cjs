const fs = require('fs');
try {
    // PowerShell > redirection often produces UTF-16LE with BOM
    const content = fs.readFileSync('phongcach_config.json', 'utf16le');
    console.log(content);
} catch (e) {
    console.error(e);
}
