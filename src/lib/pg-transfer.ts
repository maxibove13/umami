import type { EventEmitter } from 'node:events';
import { PrismaPg } from '@prisma/adapter-pg';

type Source = 'primary' | 'replica';
type Socket = EventEmitter & { bytesRead: number };
type Client = { connection?: EventEmitter & { stream?: Socket } };
const pools = new WeakSet<EventEmitter>();
const hourMs = 3_600_000;

// Additive UTC deltas. Keep no query text, URLs, parameters or row contents.
export function observePg(pool: EventEmitter, source: Source) {
  if (pools.has(pool)) return;
  pools.add(pool);
  const clients = new WeakSet<object>();
  let hour = Math.floor(Date.now() / hourMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let bytes = 0;
  let connections = 0;
  let commands = 0;
  let unsupported = 0;

  function flush() {
    if (!timer) return;
    clearTimeout(timer);
    timer = undefined;
    try {
      console.info(
        JSON.stringify({
          event: 'pg_transfer',
          service: 'umami',
          source,
          hour: new Date(hour * hourMs).toISOString(),
          bytes,
          connections,
          commands,
          unsupported,
        }),
      );
    } catch {
      // A failed log sink must not interrupt an analytics query.
    }
    bytes = connections = commands = unsupported = 0;
  }

  function tick() {
    const now = Date.now();
    const current = Math.floor(now / hourMs);
    if (current !== hour) {
      flush();
      hour = current;
    }
    if (!timer) {
      timer = setTimeout(flush, Math.min(1000, hourMs - (now % hourMs)));
      timer.unref?.();
    }
  }

  pool.on('remove', flush);
  pool.on('connect', (client: Client) => {
    if (clients.has(client)) return;
    clients.add(client);
    tick();
    const connection = client.connection;
    const socket = connection?.stream;
    if (!connection?.on || !socket?.on || !Number.isSafeInteger(socket.bytesRead)) {
      unsupported++;
      return;
    }
    connections++;
    bytes += socket.bytesRead;
    socket.on('data', (chunk: Buffer) => {
      tick();
      bytes += chunk.length;
    });
    connection.on('commandComplete', () => {
      tick();
      commands++;
    });
  });
}

// Preserve the adapter's own pool, TLS configuration and disposal lifecycle.
export class MeteredPg extends PrismaPg {
  constructor(
    url: string,
    schema: string | null,
    private readonly source: Source,
  ) {
    super({ connectionString: url }, { schema });
  }

  async connect() {
    const adapter = await super.connect();
    try {
      observePg(adapter.underlyingDriver(), this.source);
    } catch {
      // Future drivers may not expose their pool. Keep the original adapter.
    }
    return adapter;
  }
}
