(function attachCoachToolsRememberedScope(root) {
  'use strict';

  const importer = root.CoachToolsImport;
  if (!importer || typeof importer.saveRecognizedEntry !== 'function' || typeof importer.analyzeFiles !== 'function') return;

  const BASELINE_KEY = 'coachtools.desktop.cleanUploadBaseline.v1';
  const ROW_YIELD_INTERVAL = 1200;
  let mode = '';
  let pendingScope = null;
  let pendingFiles = [];
  let updateSession = null;
  let cleanSession = null;

  function $(id) { return root.document && root.document.getElementById(id); }

  function readBaseline() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(BASELINE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeBaseline(value) {
    try { root.localStorage && root.localStorage.setItem(BASELINE_KEY, JSON.stringify(value)); } catch (_) {}
  }

  function clone(value) {
    try { return value == null ? value : JSON.parse(JSON.stringify(value)); }
    catch (_) { return value; }
  }

  function currentScope() {
    const storage = root.CoachToolsStorage;
    if (!storage || typeof storage.getScope !== 'function') return null;
    try { return clone(storage.getScope()); } catch (_) { return null; }
  }

  function reusableScope(scope) {
    if (!scope) return null;
    if (scope.mode === 'all') return scope;
    return Array.isArray(scope.coaches) && scope.coaches.length ? scope : null;
  }

  function scopeLabel(scope) {
    if (!scope || scope.mode === 'all') return 'All people';
    if (scope.label) return scope.label;
    if (Array.isArray(scope.coaches) && scope.coaches.length === 1) return scope.coaches[0];
    if (Array.isArray(scope.coaches) && scope.coaches.length > 1) return `${scope.coaches.length} coaches`;
    return scope.team || scope.coordinator || scope.department || scope.mode || 'saved scope';
  }

  function showToast(message, duration) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    root.clearTimeout(showToast.timer);
    showToast.timer = root.setTimeout(() => { toast.hidden = true; }, duration || 5000);
  }

  function nextPaint() {
    return new Promise(resolve => {
      if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(() => resolve());
      else root.setTimeout(resolve, 0);
    });
  }

  function yieldMainThread() {
    if (root.scheduler && typeof root.scheduler.yield === 'function') {
      try { return root.scheduler.yield(); } catch (_) {}
    }
    return new Promise(resolve => root.setTimeout(resolve, 0));
  }

  function isBlank(value) {
    if (typeof importer.isBlank === 'function') return importer.isBlank(value);
    return value == null || (typeof value === 'string' && !value.trim());
  }

  async function trimAOAResponsive(aoa) {
    if (!Array.isArray(aoa) || !aoa.length) return Array.isArray(aoa) ? aoa : [];

    let lastRow = aoa.length - 1;
    let steps = 0;
    while (lastRow >= 0 && !(aoa[lastRow] || []).some(cell => !isBlank(cell))) {
      lastRow -= 1;
      steps += 1;
      if (steps % ROW_YIELD_INTERVAL === 0) await yieldMainThread();
    }
    if (lastRow < 0) return [];

    let lastColumn = -1;
    for (let rowIndex = 0; rowIndex <= lastRow; rowIndex += 1) {
      const row = Array.isArray(aoa[rowIndex]) ? aoa[rowIndex] : [];
      for (let column = row.length - 1; column >= 0; column -= 1) {
        if (!isBlank(row[column])) {
          lastColumn = Math.max(lastColumn, column);
          break;
        }
      }
      if (rowIndex > 0 && rowIndex % ROW_YIELD_INTERVAL === 0) await yieldMainThread();
    }
    if (lastColumn < 0) return [];

    const rows = new Array(lastRow + 1);
    for (let rowIndex = 0; rowIndex <= lastRow; rowIndex += 1) {
      const row = Array.isArray(aoa[rowIndex]) ? aoa[rowIndex] : [];
      rows[rowIndex] = row.slice(0, lastColumn + 1);
      if (rowIndex > 0 && rowIndex % ROW_YIELD_INTERVAL === 0) await yieldMainThread();
    }
    return rows;
  }

  async function parseFileResponsive(file, options) {
    await nextPaint();
    const workbook = await importer.readWorkbook(file);
    const sheets = workbook.SheetNames || [];
    const data = {};
    let totalRows = 0;
    const onProgress = options && typeof options.onProgress === 'function' ? options.onProgress : null;

    for (let index = 0; index < sheets.length; index += 1) {
      if (index > 0) await yieldMainThread();
      const name = sheets[index];
      const rawRows = root.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' });
      await yieldMainThread();
      const aoa = await trimAOAResponsive(rawRows);
      data[name] = { aoa };
      totalRows += aoa.length;
      if (onProgress) onProgress({ phase: 'reading-sheet', fileName: file.name, sheetName: name, current: index + 1, total: sheets.length });
      await nextPaint();
    }

    return {
      meta: {
        fileName: file.name,
        fileSize: Number(file.size) || 0,
        fileModifiedDate: file.lastModified ? new Date(file.lastModified).toISOString() : '',
        fileType: file.type || '',
        loadedAt: new Date().toISOString(),
        sheetsCount: sheets.length,
        totalRows
      },
      workbook: { sheets, data }
    };
  }

  async function analyzeFilesResponsive(files, options) {
    const recognized = [], needsReview = [], errors = [];
    const list = Array.from(files || []);
    for (let index = 0; index < list.length; index += 1) {
      if (index > 0) await yieldMainThread();
      const file = list[index];
      try {
        let entry;
        if (typeof importer.discoverFile === 'function') {
          entry = await importer.discoverFile(file, { ...options, ...(options && options.onProgress ? {
            onProgress: progress => options.onProgress({ ...progress, fileIndex: index, fileCount: list.length })
          } : {}) });
        } else {
          const parsed = await parseFileResponsive(file, options && options.onProgress ? {
            onProgress: progress => options.onProgress({ ...progress, fileIndex: index, fileCount: list.length })
          } : null);
          const diagnostics = root.CoachToolsDiagnostics;
          if (diagnostics) diagnostics.start('File classification', { fileName: file.name });
          const classification = importer.classifyFile(file, parsed, options);
          if (diagnostics) diagnostics.end('File classification', { fileName: file.name, datasetType: classification.id || classification.predictedId || '' });
          entry = { file, parsed, classification };
          if (options && typeof options.onProgress === 'function') options.onProgress({ phase: 'classified', fileName: file.name, datasetType: classification.id || '', fileIndex: index, fileCount: list.length, current: 1, total: 1 });
        }
        const classification = entry.classification;
        if (classification.id) recognized.push(entry);
        else needsReview.push(entry);
      } catch (error) {
        errors.push({ file, error });
      }
      await yieldMainThread();
    }
    return { recognized, needsReview, errors };
  }

  async function beginCleanSession(result) {
    const recognized = Array.isArray(result && result.recognized) ? result.recognized : [];
    const needsReview = Array.isArray(result && result.needsReview) ? result.needsReview : [];
    const errors = Array.isArray(result && result.errors) ? result.errors : [];
    const datasetTypes = Array.from(new Set(recognized.map(entry => entry && entry.classification && entry.classification.id).filter(Boolean)));
    if (!recognized.length) {
      cleanSession = null;
      pendingFiles = [];
      pendingScope = null;
      return null;
    }
    cleanSession = {
      version: 3,
      // Clean Upload does not inherit the prior authoritative scope. The new
      // selector supplies the only scope used by this session.
      scope: null,
      remaining: recognized.length,
      successfulTypes: new Set(),
      failed: needsReview.length > 0 || errors.length > 0,
      datasetTypes,
      files: (pendingFiles.length ? pendingFiles : recognized.map(entry => entry.file).filter(Boolean)).map(file => ({
        name: file.name,
        size: Number(file.size) || 0,
        lastModified: Number(file.lastModified) || 0
      }))
    };
    return cleanSession;
  }

  function finalizeCleanSession() {
    const session = cleanSession;
    if (!session || session.remaining > 0) return null;
    cleanSession = null;
    pendingFiles = [];
    pendingScope = null;
    if (!session.successfulTypes.size) return null;
    const baseline = readBaseline();
    const storage = root.CoachToolsStorage;
    if (storage && typeof storage.setScope === 'function') storage.setScope(baseline.scope);
    if (storage && typeof storage.setLastCleanScope === 'function') storage.setLastCleanScope(baseline.scope);
    root.dispatchEvent(new CustomEvent('coachtools:clean-upload-baseline', { detail: clone(baseline) }));
    showToast(`Clean Upload saved · ${baseline.datasetTypes.length} data source${baseline.datasetTypes.length === 1 ? '' : 's'} · ${scopeLabel(baseline.scope)}. Update Data will follow this baseline.`);
    return baseline;
  }

  function rememberCleanEntry(entry, scope) {
    const previous = readBaseline() || {};
    const type = entry.classification.id;
    const sourceScopes = { ...(previous.sourceScopes || {}) };
    for (const id of previous.datasetTypes || []) {
      if (!sourceScopes[id]) sourceScopes[id] = clone(previous.scope);
    }
    sourceScopes[type] = clone(entry._coachtoolsSavedScope || scope);
    const files = (previous.files || []).filter(file => (file.datasetType || importer.classifyFile?.(file, null, { authoritativeCleanUpload: true })?.id) !== type);
    files.push({ name: entry.file.name, size: Number(entry.file.size) || 0,
      lastModified: Number(entry.file.lastModified) || 0, datasetType: type });
    writeBaseline({ version: 4, createdAt: new Date().toISOString(),
      scope: clone(scope), scopeHash: scope && scope.scopeHash || '', sourceScopes,
      datasetTypes: Array.from(new Set([...(previous.datasetTypes || []), type])), files });
  }

  async function adoptCleanScope(scope) {
    if (!cleanSession || !scope) return scope;
    const normalized = typeof importer.resolveScopeSnapshot === 'function' ? await importer.resolveScopeSnapshot(scope) : clone(scope);
    cleanSession.scope = normalized;
    return normalized;
  }

  function cancelPendingCleanSession() {
    cleanSession = null;
    updateSession = null;
    pendingFiles = [];
    pendingScope = null;
    mode = '';
  }

  async function prepareUpdateSession(result) {
    const baseline = readBaseline();
    const recognized = Array.isArray(result && result.recognized) ? result.recognized : [];
    if (!recognized.length) {
      updateSession = null;
      return;
    }
    const selected = baseline && Array.isArray(baseline.datasetTypes) && baseline.datasetTypes.length
      ? new Set(baseline.datasetTypes)
      : null;
    const sourceScopes = { ...(baseline && baseline.sourceScopes || {}) };
    // Older Clean Uploads recorded All after a failed people filter. Recover the
    // requested source names from pointer metadata without reading stored rows.
    const statuses = root.CoachToolsData && typeof root.CoachToolsData.getStatus === 'function'
      ? await root.CoachToolsData.getStatus() : [];
    for (const status of statuses) {
      const diagnostics = status.scopeMatchDiagnostics;
      const selection = diagnostics && diagnostics.uploadPeopleSelection;
      if (!selection || selection.mode !== 'selected' || !(selection.includesAllRows || diagnostics.peopleFilterFallback)) continue;
      const names = Array.isArray(selection.names) ? selection.names : [];
      sourceScopes[status.id] = {
        mode: 'team', label: 'Selected coaches', coaches: names,
        sourceSelections: { [status.id]: names }
      };
    }
    const resolution = root.CoachToolsData && typeof root.CoachToolsData.resolveUpdateScope === 'function'
      ? await root.CoachToolsData.resolveUpdateScope(selected ? Array.from(selected) : undefined)
      : { needsReview: false, scope: reusableScope(baseline && baseline.scope) || reusableScope(currentScope()), source: baseline ? 'clean-baseline' : 'global-scope' };
    if (resolution.needsReview && recognized.every(entry => sourceScopes[entry.classification.id])) {
      resolution.needsReview = false;
      resolution.scope = clone(baseline?.scope || Object.values(sourceScopes)[0]);
    }
    updateSession = { baseline: baseline || null, sourceScopes, resolution, remaining: recognized.length, plannedAt: new Date().toISOString() };

    for (const entry of recognized) {
      const type = entry && entry.classification && entry.classification.id;
      entry._coachtoolsBaselineSkip = Boolean(selected && !selected.has(type) && !entry.classification.manualSourceSelection);
      entry._coachtoolsUpdatePlan = null;
      if (entry._coachtoolsBaselineSkip) {
        entry.parsed = null;
        entry.rawWorkbook = null;
      }
    }
    if (resolution.needsReview) return;

    const plansByType = new Map();
    for (const entry of recognized) {
      if (entry._coachtoolsBaselineSkip) continue;
      const type = entry.classification.id;
      try {
        const prepared = await prepareUpdateDataset(entry, { scope: sourceScopes[type] || resolution.scope });
        const metadata = updateMetadata(entry, prepared);
        const inspection = root.CoachToolsData && typeof root.CoachToolsData.inspectDataset === 'function'
          ? await root.CoachToolsData.inspectDataset(type, prepared.dataset, metadata)
          : { status: 'new', reason: 'No comparison service was available.', becomesCurrent: true, candidate: { periodSort: entry.classification.detectedPeriod && entry.classification.detectedPeriod.sortKey || '' } };
        const plan = { prepared, metadata, inspection, selected: false };
        entry._coachtoolsUpdatePlan = plan;
        if (!plansByType.has(type)) plansByType.set(type, []);
        plansByType.get(type).push({ entry, plan });
      } catch (error) {
        entry._coachtoolsUpdatePlan = {
          error,
          selected: false,
          inspection: { status: 'needs-review', reason: error && error.message || String(error), becomesCurrent: false }
        };
      }
      await yieldMainThread();
    }

    for (const plans of plansByType.values()) {
      const actionable = plans
        .filter(item => ['new', 'updated'].includes(item.plan.inspection && item.plan.inspection.status))
        .sort((left, right) => {
          const leftPeriod = String(left.plan.inspection.candidate && left.plan.inspection.candidate.periodSort || '');
          const rightPeriod = String(right.plan.inspection.candidate && right.plan.inspection.candidate.periodSort || '');
          return rightPeriod.localeCompare(leftPeriod)
            || (Number(right.entry.file && right.entry.file.lastModified) || 0) - (Number(left.entry.file && left.entry.file.lastModified) || 0)
            || String(right.entry.file && right.entry.file.name || '').localeCompare(String(left.entry.file && left.entry.file.name || ''));
        });
      if (actionable[0]) actionable[0].plan.selected = true;
    }
  }

  async function prepareUpdateDataset(entry, options) {
    if (!entry || !entry.parsed || !entry.classification || !entry.classification.id) {
      throw new Error('The file has not been safely classified.');
    }
    if (typeof importer.prepareRecognizedEntry === 'function') {
      await yieldMainThread();
      return importer.prepareRecognizedEntry(entry, options);
    }
    const type = entry.classification.id;
    const scopeSnapshot = typeof importer.resolveScopeSnapshot === 'function'
      ? await importer.resolveScopeSnapshot(options && options.scope || { mode: 'all', label: 'All people' })
      : options && options.scope;
    await yieldMainThread();
    const parsed = entry.rawWorkbook && typeof importer.materializeDiscoveredEntry === 'function'
      ? await importer.materializeDiscoveredEntry(entry, scopeSnapshot, options)
      : entry.parsed;
    entry.parsed = parsed;
    entry.rawWorkbook = null;
    const result = importer.prepareScopedDataset(parsed, type, scopeSnapshot, { ...(options || {}), clone: false, detectedPeriod: entry.classification.detectedPeriod });
    if (!result.valid) {
      const error = new Error(result.reason);
      error.name = 'CoachToolsScopeValidationError';
      error.code = 'COACHTOOLS_SCOPE_REVIEW';
      error.scopeMatchDiagnostics = result.diagnostics;
      throw error;
    }
    return result;
  }

  function updateMetadata(entry, prepared) {
    const dataset = prepared.dataset;
    return {
      originalFileName: entry.file && entry.file.name || dataset.meta && dataset.meta.fileName || '',
      fileSize: entry.file && entry.file.size || dataset.meta && dataset.meta.fileSize || 0,
      fileModifiedDate: entry.file && entry.file.lastModified ? new Date(entry.file.lastModified).toISOString() : dataset.meta && dataset.meta.fileModifiedDate || '',
      rowCount: dataset.meta && dataset.meta.totalRows || 0,
      detectedPeriod: entry.classification.detectedPeriod,
      classificationMethod: entry.classification.classificationMethod || entry.classification.reason || 'filename+headers',
      validationStatus: entry.classification.validation && entry.classification.validation.valid === false ? 'needs-review' : 'ready',
      automaticImport: true,
      scopeSnapshot: prepared.scopeSnapshot,
      scopeHash: prepared.scopeHash,
      scopeMode: prepared.scopeSnapshot.mode,
      scopedRowCount: prepared.matchedRows,
      scopeMatchDiagnostics: prepared.diagnostics,
      scopedFingerprint: prepared.scopedFingerprint
    };
  }

  async function saveUpdateEntryResponsive(entry, options) {
    if (!root.CoachToolsData || typeof root.CoachToolsData.importDataset !== 'function') {
      throw new Error('The central CoachTools data API is unavailable.');
    }
    const type = entry.classification.id;
    const plan = entry._coachtoolsUpdatePlan;
    if (plan && plan.inspection && plan.inspection.status === 'needs-review') {
      if (importer.overrideEntry) return importer.overrideEntry(entry, options, plan.error || new Error(plan.inspection.reason || 'Update needs review.'));
      throw plan.error || new Error(plan.inspection.reason || 'Update needs review. The existing dataset was retained.');
    }
    if (plan && !plan.selected) {
      entry.parsed = null;
      return {
        status: 'duplicate',
        comparisonStatus: plan.inspection && plan.inspection.status || 'current',
        skippedByUpdatePlan: true,
        dataset: plan.inspection && (plan.inspection.current || plan.inspection.candidate) || null
      };
    }
    const prepared = plan && plan.prepared || await prepareUpdateDataset(entry, options);
    const dataset = prepared.dataset;
    await nextPaint();
    let result;
    try { result = await root.CoachToolsData.importDataset(type, dataset, plan && plan.metadata || updateMetadata(entry, prepared)); }
    catch(error) { if(!importer.overrideEntry) throw error; result=await importer.overrideEntry(entry,options,error); }
    // Once IndexedDB owns the update, release the parsed workbook before the next
    // file is prepared. This keeps multi-file updates from accumulating huge trees.
    entry.parsed = null;
    return { ...result, comparisonStatus: plan && plan.inspection && plan.inspection.status || result.status };
  }

  const originalSaveRecognizedEntry = importer.saveRecognizedEntry.bind(importer);

  const enhancedImporter = {
    ...importer,
    async analyzeFiles(files, options) {
      const requestedMode = mode;
      const analysisOptions = requestedMode === 'clean' ? { ...options, authoritativeCleanUpload: true, manualSourceSelection: true } : options;
      const result = await analyzeFilesResponsive(files, analysisOptions);
      if(importer.reviewMonthlyEntries)await importer.reviewMonthlyEntries(result,analysisOptions);
      if (analysisOptions?.manualSourceSelection && importer.resolveUnidentifiedFiles) await importer.resolveUnidentifiedFiles(result, analysisOptions);
      if (requestedMode === 'clean') {
        await beginCleanSession(result);
        result.cleanMode = true;
        mode = '';
      } else if (requestedMode === 'update') {
        await prepareUpdateSession(result);
        result.updateMode = true;
        result.authoritativeUpdateScope = updateSession && updateSession.resolution && clone(updateSession.resolution.scope);
        result.updateScopeNeedsReview = Boolean(updateSession && updateSession.resolution && updateSession.resolution.needsReview);
        result.updateScopeReason = updateSession && updateSession.resolution && updateSession.resolution.reason || '';
        mode = '';
      }
      return result;
    },
    async saveRecognizedEntry(entry, options) {
      const nextOptions = { ...(options || {}) };
      const session = updateSession;
      const baselineScope = session && session.resolution && reusableScope(session.resolution.scope);
      const savedBaseline = readBaseline();
      const cleanScope = reusableScope(savedBaseline && savedBaseline.scope);
      if (session && baselineScope) {
        nextOptions.scope = baselineScope;
      } else if (!cleanSession && Object.prototype.hasOwnProperty.call(nextOptions, 'scope') && nextOptions.scope === null) {
        nextOptions.scope = baselineScope || cleanScope || reusableScope(currentScope());
      }

      if (session && session.sourceScopes?.[entry?.classification?.id]) nextOptions.scope = clone(session.sourceScopes[entry.classification.id]);
      let result = null;
      try {
        if (cleanSession) {
          nextOptions.authoritativeCleanUpload = true;
          if (!nextOptions.scope) nextOptions.scope = { mode: 'all', label: 'All people' };
          nextOptions.scope = await adoptCleanScope(nextOptions.scope);
        }
        if (session && session.resolution && session.resolution.needsReview && !session.sourceScopes?.[entry?.classification?.id]) throw new Error(session.resolution.reason || 'Update needs scope review.');
        if (entry && entry._coachtoolsBaselineSkip) {
          result = { status: 'duplicate', comparisonStatus: 'skipped', skippedByCleanUploadBaseline: true };
          return result;
        }
        if (session) {
          // Give the progress UI a frame before each expensive persistence stage,
          // then use the update-specific preparation path that filters in chunks
          // instead of JSON-cloning the entire parsed workbook first.
          await nextPaint();
          result = await saveUpdateEntryResponsive(entry, nextOptions);
          if (savedBaseline && entry._coachtoolsUpdatePlan?.selected && result?.dataset && ['new', 'updated', 'imported', 'replacement'].includes(result.status)) {
            const preparedScope = entry._coachtoolsUpdatePlan.prepared.scopeSnapshot;
            const latest = readBaseline();
            if (latest) {
              latest.sourceScopes = { ...(latest.sourceScopes || {}), [entry.classification.id]: clone(preparedScope) };
              writeBaseline(latest);
            }
          }
          return result;
        }
        result = await originalSaveRecognizedEntry(entry, nextOptions);
        return result;
      } catch (error) {
        if (cleanSession) cleanSession.failed = true;
        throw error;
      } finally {
        if (cleanSession && cleanSession.remaining > 0) {
          if (result && entry && entry.classification && entry.classification.id) {
            cleanSession.successfulTypes.add(entry.classification.id);
            rememberCleanEntry(entry, nextOptions.scope);
          }
          cleanSession.remaining -= 1;
          if (cleanSession.remaining <= 0) finalizeCleanSession();
        }
        if (updateSession && updateSession.remaining > 0) {
          updateSession.remaining -= 1;
          if (updateSession.remaining <= 0) updateSession = null;
        }
      }
    }
  };

  root.CoachToolsImport = Object.freeze(enhancedImporter);

  function addCleanUploadButtons() {
    if (root.document.querySelector('[data-action="clean-upload-data"]')) return;

    const topUpdate = root.document.querySelector('.command-bar [data-action="update-data"]');
    if (topUpdate) {
      const button = root.document.createElement('button');
      button.type = 'button';
      button.className = 'command-button secondary';
      button.dataset.action = 'clean-upload-data';
      button.textContent = 'Clean Upload';
      topUpdate.insertAdjacentElement('afterend', button);
    }

    const panelUpdate = root.document.querySelector('#dataPanel [data-action="update-data"]');
    if (panelUpdate) {
      const button = root.document.createElement('button');
      button.type = 'button';
      button.className = 'command-button secondary';
      button.dataset.action = 'clean-upload-data';
      button.textContent = 'Clean Upload';
      panelUpdate.insertAdjacentElement('afterend', button);
    }
  }

  function bind() {
    addCleanUploadButtons();

    root.document.addEventListener('click', event => {
      const actionElement = event.target && event.target.closest && event.target.closest('[data-action]');
      const action = actionElement && actionElement.dataset.action;
      if (action === 'clean-upload-data' || action === 'quick-upload-data') {
        event.preventDefault();
        event.stopImmediatePropagation?.();
        if (root.CoachToolsRememberedData?.isBusy()) return;
        updateSession = null;
        mode = 'clean';
        pendingScope = null;
        pendingFiles = [];
        if (action === 'clean-upload-data' && root.CoachToolsRememberedData?.canChooseCleanUploadFolder()) {
          root.CoachToolsRememberedData.cleanUploadFromDirectory();
          return;
        }
        const input = $('quickDataInput');
        if (input) { input.removeAttribute?.('webkitdirectory'); input.removeAttribute?.('directory'); input.multiple=true; input.value=''; input.click(); }
      } else if (action === 'update-data' && root.location.protocol === 'file:' && !root.CoachToolsRememberedData) {
        mode = 'update';
      }
    }, true);

    const input = $('quickDataInput');
    if (input) input.addEventListener('change', event => {
      if (mode !== 'clean') return;
      pendingFiles = Array.from(event.target && event.target.files || []);
      if (!pendingFiles.length) {
        mode = '';
        pendingScope = null;
      }
    }, true);
    if (input) input.addEventListener('cancel', () => {
      if (mode === 'clean') cancelPendingCleanSession();
      else if (mode === 'update') { mode = ''; updateSession = null; }
    }, true);
  }

  root.CoachToolsCleanUploadBaseline = Object.freeze({
    VERSION: '3.0.0',
    getBaseline: readBaseline,
    clearBaseline() {
      try { root.localStorage.removeItem(BASELINE_KEY); } catch (_) {}
      updateSession = null;
      cancelPendingCleanSession();
    },
    cancelPending: cancelPendingCleanSession,
    hasPending: () => Boolean(cleanSession)
  });

  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})(window);
