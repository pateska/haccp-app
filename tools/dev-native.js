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
    devReset: () => Object.keys(localStorage).filter(k => k.startsWith(KEY)).forEach(k => localStorage.removeItem(k))
  };
}());
