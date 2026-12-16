// Smallest Node web service FBNEX can run: listen on 0.0.0.0 and the port in PORT.
require('node:http').createServer((req, res) => res.end('fbnex-example-node')).listen(process.env.PORT, '0.0.0.0');
