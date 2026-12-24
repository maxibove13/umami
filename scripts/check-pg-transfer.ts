// Optional local smoke. Never use application credentials or a remote host.
import assert from 'node:assert/strict';

async function run() {
  const url = 'postgresql://fixture@127.0.0.1:56172/postgres?sslmode=verify-full&schema=public';
  process.env.DATABASE_URL = url;
  delete process.env.LOG_QUERY;
  const replica = process.argv.includes('--replica');
  if (replica) process.env.DATABASE_REPLICA_URL = url;
  else delete process.env.DATABASE_REPLICA_URL;
  const events: { source: string; bytes: number; commands: number; connections: number }[] = [];
  const out = console.info;
  console.info = (line: unknown) => {
    if (typeof line === 'string' && line.startsWith('{"event":"pg_transfer"'))
      events.push(JSON.parse(line));
  };
  const { default: prisma, getRawQueryClient } = await import('../src/lib/prisma');
  const client = prisma.client;
  try {
    const roles = replica ? ['primary', 'replica'] : ['primary'];
    for (const source of roles) {
      const target = getRawQueryClient(client, {
        useReplica: source === 'replica',
        write: source === 'primary',
      });
      for (let i = 0; i < 3; i++) {
        const result = (await target.$queryRawUnsafe(
          "select ssl,repeat('private-marker',256) as value from pg_stat_ssl where pid=pg_backend_pid()",
        )) as { ssl: boolean; value: string }[];
        assert.equal(result[0].ssl, true);
        assert.equal(result[0].value.length, 3584);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 1200));
    assert(!JSON.stringify(events).includes('private-marker'));
    for (const role of roles) {
      const totals = events.filter(event => event.source === role);
      assert.equal(
        totals.reduce((n, event) => n + event.connections, 0),
        1,
      );
      assert(totals.reduce((n, event) => n + event.bytes, 0) > 10752);
      assert.equal(
        totals.reduce((n, event) => n + event.commands, 0),
        3,
      );
    }
    out(events);
  } finally {
    console.info = out;
    await client.$disconnect();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
