/* Same keys on future versions. No artwork, Arabic text or preferences leave this browser. */
const AtlasStore = (() => {
  let opening;
  function db() {
    if (!opening) opening = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('No local database')); return; }
      const req = indexedDB.open('tafsir-atlas-local', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('values');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Local database is blocked'));
    });
    return opening;
  }
  async function run(mode, operation) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('values', mode);
      const result = operation(tx.objectStore('values'));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = tx.onerror = () => reject(tx.error || result?.error || new Error('Could not save locally'));
    });
  }
  return {
    get: key => run('readonly', s => s.get(key)),
    set: (key, value) => run('readwrite', s => s.put(value, key)),
    restore: ({prefs, packages, additions}) => run('readwrite', s => { s.put(prefs, 'preferences'); s.put(packages, 'packages'); s.put(additions, 'additions'); }),
  };
})();
