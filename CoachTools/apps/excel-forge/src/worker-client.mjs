export function workerRunner(workerSource) {
  return function createRun(flow, { mode, throughStepId, stepIds, breakpoints, settings, onEvent, onPrompt, savedData } = {}) {
    const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    let worker;
    try { worker = new Worker(workerUrl, { name: 'Excel Forge workbook processing' }); }
    catch (error) { URL.revokeObjectURL(workerUrl); throw error; }
    let settled = false;
    let answerId = null;
    let finish;
    let fail;
    const start = performance.now();
    const startedAt = new Date().toISOString();
    const steps = [];
    const storageAbort = new AbortController();
    const cursors = new Set();
    let counts = {};
    const result = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
    async function releaseCursor(cursor) {
      try { await savedData({ type: 'close', cursor }, {}); }
      catch { /* The run no longer needs the cursor. */ }
    }
    function close() {
      settled = true;
      storageAbort.abort();
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
      for (const cursor of cursors) void releaseCursor(cursor);
      cursors.clear();
    }
    async function relaySavedData({ id, request }) {
      try {
        if (typeof savedData !== 'function') throw new Error('Open Excel Forge from CoachingTools Data Management to use saved data.');
        if (request.type !== 'open' && !cursors.has(request.cursor)) throw new Error('This saved data source is closed.');
        const value = await savedData(request, request.type === 'close' ? {} : { signal: storageAbort.signal });
        if (request.type === 'close') cursors.delete(request.cursor);
        if (request.type === 'open' && value?.cursor) {
          if (settled) { await releaseCursor(value.cursor); return; }
          cursors.add(value.cursor);
        }
        if (!settled) worker.postMessage({ type: 'saved-data-result', id, value });
      } catch (error) {
        if (!settled) worker.postMessage({ type: 'saved-data-result', id, error: error?.message || String(error) });
      }
    }
    worker.onmessage = ({ data }) => {
      if (settled) return;
      if (data.type === 'saved-data') {
        void relaySavedData(data);
        return;
      }
      if (data.type === 'event') {
        const event = data.event;
        const { processed, filesProcessed, warningCount, errorCount } = event;
        counts = { processed, filesProcessed, warningCount, errorCount };
        if (event.type === 'log' && steps.length < 1500) steps.push(event);
        onEvent?.(event);
      }
      if (data.type === 'prompt') {
        answerId = data.id;
        onPrompt?.(data.payload);
      }
      if (data.type === 'result' || data.type === 'failure') {
        close();
        if (data.type === 'result') finish(data.result);
        else fail(new Error(data.message));
      }
    };
    worker.onerror = event => {
      if (settled) return;
      close();
      fail(new Error(event.message || 'The background worker could not start. Open the application in a current Chromium browser or Firefox.'));
    };
    try { worker.postMessage({ type: 'start', flow, config: { mode, throughStepId, stepIds, breakpoints, settings } }); }
    catch (error) { close(); fail(error); }
    return {
      result,
      answer(value) {
        if (settled || answerId === null) return;
        const buffers = Array.isArray(value) ? value.filter(item => item?.bytes instanceof ArrayBuffer).map(item => item.bytes) : [];
        worker.postMessage({ type: 'answer', id: answerId, value }, buffers);
        answerId = null;
      },
      stop() {
        if (settled) return;
        close();
        finish({ status: 'stopped', flowName: flow.name, flowId: flow.id, startedAt, finishedAt: new Date().toISOString(), elapsed: Math.round(performance.now() - start), ...counts, steps, outputs: [], variables: {}, inspector: {} });
      },
    };
  };
}
