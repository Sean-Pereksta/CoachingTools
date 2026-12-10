(function (root) {
  'use strict';

  const core = typeof module !== 'undefined' && module.exports
    ? require('./retail-back-office-core.js')
    : root.RetailBackOfficeCore;
  const storageKey = 'coachtools.retailBackOfficeAllstar.library.v1';

  function normalizeReport(raw) {
    if (!raw || raw.version !== core.VERSION || !Array.isArray(raw.teams) || !Array.isArray(raw.stats)) {
      throw new Error('Choose a Retail Back Office rule set exported from this tool.');
    }
    return core.normalizeConfig(raw);
  }

  function readLibrary(storage) {
    const saved = storage.getItem(storageKey);
    if (saved === null) return { reports: [], selectedId: '' };

    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed?.reports)) throw new Error('The saved rule library has an invalid format.');

    const reports = parsed.reports.map(normalizeReport);
    const selectedId = reports.some(report => report.id === parsed.selectedId) ? parsed.selectedId : '';
    return { reports, selectedId };
  }

  function writeLibrary(storage, library) {
    storage.setItem(storageKey, JSON.stringify(library));
    return library;
  }

  function createLibrary(getStorage = () => root.localStorage) {
    return {
      read() {
        return readLibrary(getStorage());
      },

      save(config) {
        const report = normalizeReport(config);
        if (!report.name) throw new Error('Enter a rule set name before saving.');

        const storage = getStorage();
        const library = readLibrary(storage);
        const index = library.reports.findIndex(saved => saved.id === report.id);
        if (index === -1) library.reports.push(report);
        else library.reports[index] = report;
        library.selectedId = report.id;
        return writeLibrary(storage, library);
      },

      select(id) {
        const storage = getStorage();
        const library = readLibrary(storage);
        if (id && !library.reports.some(report => report.id === id)) {
          throw new Error('This rule set is no longer in the saved library.');
        }
        if (library.selectedId === id) return library;
        library.selectedId = id;
        return writeLibrary(storage, library);
      },

      remove(id) {
        const storage = getStorage();
        const library = readLibrary(storage);
        const reports = library.reports.filter(report => report.id !== id);
        if (reports.length === library.reports.length) return library;
        const selectedId = library.selectedId === id ? '' : library.selectedId;
        return writeLibrary(storage, { reports, selectedId });
      }
    };
  }

  const api = { createLibrary, normalizeReport };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RetailBackOfficeRuleLibrary = api;
})(globalThis);
