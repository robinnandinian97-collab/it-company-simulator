import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

/**
 * Schlanker WebSocket-Server (RFC 6455) ohne zusätzliche Pakete: Handshake, Textnachrichten, Ping/Pong, Schließen.
 * Reicht für die lokale Verbindung zwischen Spielkern, Godot und Oberfläche (kleine JSON-Nachrichten, nur Loopback).
 */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 16 * 1024 * 1024;

export interface WsConnection {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  readonly open: boolean;
}

export interface WsHandlers {
  onMessage(conn: WsConnection, text: string): void;
  onClose(conn: WsConnection): void;
}

/** HTTP-Upgrade annehmen; gibt die Verbindung zurück oder null (ungültige Anfrage) */
export function acceptUpgrade(req: IncomingMessage, socket: Duplex, handlers: WsHandlers): WsConnection | null {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string' || (req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));

  let open = true;
  let buffer = Buffer.alloc(0);
  let fragments: Buffer[] = [];

  const frame = (opcode: number, payload: Buffer): Buffer => {
    const len = payload.length;
    const head = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    if (len < 126) head[1] = len;
    else if (len < 65536) {
      head[1] = 126;
      head.writeUInt16BE(len, 2);
    } else {
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([head, payload]);
  };

  const conn: WsConnection = {
    get open() {
      return open;
    },
    send(text) {
      if (open) socket.write(frame(0x1, Buffer.from(text, 'utf8')));
    },
    close(code = 1000, reason = '') {
      if (!open) return;
      open = false;
      const p = Buffer.alloc(2 + Buffer.byteLength(reason));
      p.writeUInt16BE(code, 0);
      p.write(reason, 2);
      socket.write(frame(0x8, p));
      socket.end();
      handlers.onClose(conn);
    },
  };

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > MAX_MESSAGE) return conn.close(1009, 'zu groß');
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buffer.subarray(offset + maskLen, offset + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) return conn.close();
      if (opcode === 0x9) {
        socket.write(frame(0xa, payload)); // Ping → Pong
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          handlers.onMessage(conn, text);
        }
      }
    }
  });
  socket.on('close', () => {
    if (open) {
      open = false;
      handlers.onClose(conn);
    }
  });
  // Gegenseite schließt ohne Close-Frame (Prozess beendet): Der HTTP-Server erlaubt halb offene Verbindungen, ohne
  // eigenes end() käme 'close' nie – der Client bliebe angemeldet (z. B. Spieluhr liefe weiter).
  socket.on('end', () => socket.end());
  socket.on('error', () => socket.destroy());
  return conn;
}
