import { actions, formulaCatalog, validateFlow } from './engine.mjs';
import { mountApp } from './editor.mjs';
import { workbookArt } from './illustration.mjs';
import { mountRunner } from './runner.mjs';
import { templates } from './templates.mjs';
import { workerRunner } from './worker-client.mjs';

const savedData = globalThis.ExcelForgeSavedData;
const runInWorker = workerRunner(globalThis.excelForgeWorkerSource);

mountApp({
  actions, formulaCatalog, validateFlow, mountRunner, templates, savedData,
  createRun: (flow, options) => runInWorker(flow, { ...options, savedData }),
  art: workbookArt(),
});
