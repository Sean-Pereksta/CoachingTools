import { executeFlow } from './engine.mjs';

let pending = null;
let active = false;
let promptSequence = 0;
let storageSequence = 0;
const storageRequests = new Map();

self.onmessage = async ({ data }) => {
  if (data.type === 'saved-data-result') {
    const request = storageRequests.get(data.id);
    if (request) {
      storageRequests.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data.value);
    }
    return;
  }
  if (data.type === 'answer') {
    if (pending?.id === data.id) {
      const { resolve } = pending;
      pending = null;
      resolve(data.value);
    }
    return;
  }
  if (data.type !== 'start' || active) return;
  active = true;
  try {
    const result = await executeFlow(data.flow, data.config, {
      onEvent: event => self.postMessage({ type: 'event', event }),
      prompt: payload => new Promise(resolve => {
        const id = ++promptSequence;
        pending = { id, resolve };
        self.postMessage({ type: 'prompt', id, payload });
      }),
      savedData: request => new Promise((resolve, reject) => {
        const id = ++storageSequence;
        storageRequests.set(id, { resolve, reject });
        self.postMessage({ type: 'saved-data', id, request });
      }),
    });
    const transfers = [...new Set(result.outputs.map(file => file.bytes.buffer))];
    self.postMessage({ type: 'result', result }, transfers);
  } catch (error) {
    self.postMessage({ type: 'failure', message: error?.message || String(error) });
  } finally {
    active = false;
  }
};
