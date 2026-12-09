'use strict';
// Stand-in for the Android app's HaccpNative bridge, for testing local mode in a desktop browser.
// Only served by a test server started with HACCP_DEV_NATIVE=1. Files go to localStorage.
(function () {
  const KEY = 'haccp.dev.file.';
  window.HaccpNative = {
    loadFile: name => localStorage.getItem(KEY + name),
    saveFile: (name, json) => { localStorage.setItem(KEY + name, json); return true; },
    archiveFile: (name, tag) => { localStorage.setItem('haccp.dev.archive.' + tag + '-' + name, localStorage.getItem(KEY + name) || 'null'); return true; },
    print: () => console.log('print'),
    // App update: localStorage 'haccp.dev.update' = '2.9' pretends that version is in the Zentrale.
    updateStatus: () => {
      const v = localStorage.getItem('haccp.dev.update');
      return JSON.stringify({ current: 'dev', currentCode: 1, available: !!v, versionName: v, versionCode: v ? 99 : null, checkedAt: Date.now(), error: null, canInstall: true });
    },
    updateCheck: () => setTimeout(() => window.HaccpShell.onSync({ event: 'updateChecked', ok: true, available: !!localStorage.getItem('haccp.dev.update') }), 300),
    updateInstall: () => setTimeout(() => window.HaccpShell.onSync({ event: 'updateStarted', ok: true }), 800),
    devReset: () => Object.keys(localStorage).filter(k => k.startsWith(KEY)).forEach(k => localStorage.removeItem(k))
  };
}());
