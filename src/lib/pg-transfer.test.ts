import { EventEmitter } from 'node:events';
import { afterEach, expect, test, vi } from 'vitest';
import { observePg } from './pg-transfer';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('counts each client once across reuse and never logs row data', () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  const pool = new EventEmitter();
  const stream = Object.assign(new EventEmitter(), { bytesRead: 33 });
  const connection = Object.assign(new EventEmitter(), { stream });
  const client = { connection };
  observePg(pool, 'primary');
  observePg(pool, 'primary');
  pool.emit('connect', client);
  pool.emit('connect', client);
  stream.emit('data', Buffer.from('secret'));
  connection.emit('commandComplete', { text: 'secret' });
  stream.emit('data', Buffer.alloc(12));
  pool.emit('remove', client);
  vi.advanceTimersByTime(1200);
  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0][0]).not.toContain('secret');
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
    event: 'pg_transfer',
    service: 'umami',
    source: 'primary',
    bytes: 51,
    commands: 1,
    connections: 1,
  });
});

test('separates UTC hours across suspension, even with an unsupported client', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T23:59:59.990Z'));
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  const pool = new EventEmitter();
  observePg(pool, 'replica');
  pool.emit('connect', {});
  vi.setSystemTime(new Date('2026-01-02T00:02:00.000Z'));
  pool.emit('connect', {});
  vi.advanceTimersByTime(1100);
  expect(log.mock.calls.map(([line]) => JSON.parse(line))).toMatchObject([
    { hour: '2026-01-01T23:00:00.000Z', source: 'replica', unsupported: 1 },
    { hour: '2026-01-02T00:00:00.000Z', source: 'replica', unsupported: 1 },
  ]);
});
