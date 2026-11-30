import { createServer, Server, Socket } from 'net';
import { Logger } from '@nestjs/common';

/**
 * MLLP (Minimal Lower Layer Protocol) listener — how real analyzers push HL7.
 *
 * Frame = <VT> payload <FS> <CR>   (0x0B ... 0x1C 0x0D)
 * Analyzers connect over TCP (default port 6661) and expect an ACK frame back.
 *
 * Enable with: MLLP_ENABLED=true MLLP_PORT=6661
 */
const VT = 0x0b;
const FS = 0x1c;
const CR = 0x0d;

export class MllpListener {
  private readonly logger = new Logger(MllpListener.name);
  private server?: Server;
  private buffers = new Map<Socket, Buffer>();

  constructor(private readonly onMessage: (payload: string, remote: string) => Promise<void>) {}

  start(port: number) {
    this.server = createServer((socket) => {
      const remote = `${socket.remoteAddress}:${socket.remotePort}`;
      this.buffers.set(socket, Buffer.alloc(0));
      this.logger.log(`Analyzer connected from ${remote}`);

      socket.on('data', (chunk) => {
        const buf = Buffer.concat([this.buffers.get(socket) ?? Buffer.alloc(0), chunk]);
        let startIdx = buf.indexOf(VT);
        let endIdx = buf.indexOf(FS);

        while (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
          const payload = buf.subarray(startIdx + 1, endIdx).toString('utf8');
          const ack = Buffer.concat([Buffer.from([VT]), Buffer.from('MSA|AA|OK', 'utf8'), Buffer.from([FS, CR])]);
          socket.write(ack);

          this.onMessage(payload, remote).catch((e) =>
            this.logger.error(`Ingest failed for ${remote}: ${(e as Error).message}`),
          );

          const rest = buf.subarray(endIdx + 2);
          startIdx = rest.indexOf(VT);
          endIdx = rest.indexOf(FS);
          this.buffers.set(socket, rest);
          if (startIdx === -1 || endIdx === -1) return;
        }

        this.buffers.set(socket, buf);
      });

      socket.on('close', () => {
        this.buffers.delete(socket);
        this.logger.log(`Analyzer disconnected ${remote}`);
      });
      socket.on('error', (e) => this.logger.warn(`Socket error ${remote}: ${e.message}`));
    });

    this.server.listen(port, '0.0.0.0', () =>
      this.logger.log(`MLLP listener ready on 0.0.0.0:${port} (HL7 over TCP)`),
    );
    return this.server;
  }

  stop() {
    this.server?.close();
    this.buffers.clear();
  }
}
