
const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
// Verifies the MLLP TCP listener: connect, send an HL7 frame, expect an MSA|AA ACK.
const net = require('net');
const { MllpListener } = require(BACKEND_ROOT + '/dist/integrations/mllp.listener.js');

const VT = Buffer.from([0x0b]), FS = Buffer.from([0x1c]), CR = Buffer.from([0x0d]);
let received = null;
const listener = new MllpListener(async (payload) => { received = payload; });
const server = listener.start(6661);

setTimeout(() => {
  const hl7 = 'MSH|^~\\&|COBAS|SANDOSE|LIMS|LAPETOS|20261122101500||ORU^R01|MLLP001|P|2.5\rOBR|1|LAB-861399|LAB-861399|PANEL\rOBX|1|NM|BIO-026^Creatinine^L||1.4|mg/dL|0.6-1.2|H|||F\r';
  const sock = net.connect(6661, '127.0.0.1', () => {
    sock.write(Buffer.concat([VT, Buffer.from(hl7, 'utf8'), FS, CR]));
  });
  sock.on('data', (data) => {
    const text = data.toString('utf8').replace(/[\x0b\x1c\x0d]/g, '');
    const ackOk = text.includes('MSA|AA');
    const parsedOk = received && received.includes('OBX|1|NM|BIO-026');
    console.log(`${ackOk ? '✅' : '❌'} MLLP ACK returned — "${text}"`);
    console.log(`${parsedOk ? '✅' : '❌'} Message body received by listener`);
    console.log(`${parsedOk && received.includes('LAB-861399') ? '✅' : '❌'} Lab number readable in payload`);
    sock.destroy();
    listener.stop();
    server.close();
    process.exit(ackOk && parsedOk ? 0 : 1);
  });
  sock.on('error', (e) => { console.error('❌ socket', e.message); process.exit(1); });
}, 400);
