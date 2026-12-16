// A front-end "build" with no server of its own: writes dist/index.html, which FBNEX serves.
const fs = require('node:fs');
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', 'fbnex-example-static-build');
