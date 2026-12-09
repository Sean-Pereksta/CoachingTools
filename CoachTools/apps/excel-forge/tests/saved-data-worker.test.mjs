import assert from 'node:assert/strict';
import test from 'node:test';
import { workerRunner } from '../src/worker-client.mjs';

test('canceling a report closes any saved file cursor that finishes opening', async () => {
  const originalWorker = globalThis.Worker;
  let worker;
  globalThis.Worker = class Worker {
    constructor() { worker = this; }
    postMessage(message) { this.sent = message; }
    terminate() { this.terminated = true; }
  };
  try {
    let resolveOpen;
    let resolveClosed;
    let signal;
    const closed = new Promise(resolve => { resolveClosed = resolve; });
    const start = workerRunner('');
    const runtime = start({ id: 'source', name: 'Source test' }, {
      async savedData(request, options) {
        if (request.type === 'close') { resolveClosed(request.cursor); return; }
        signal = options.signal;
        return new Promise(open => { resolveOpen = open; });
      },
    });
    worker.onmessage({ data: { type: 'saved-data', id: 1, request: { type: 'open', sourceId: 'weeklyRetail' } } });
    runtime.stop();
    assert.ok(signal.aborted);
    assert.ok(worker.terminated);
    resolveOpen({ cursor: 'opened-after-stop' });
    assert.equal((await runtime.result).status, 'stopped');
    assert.equal(await closed, 'opened-after-stop');
    assert.equal(worker.sent.type, 'start');
  } finally {
    if (originalWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = originalWorker;
  }
});
