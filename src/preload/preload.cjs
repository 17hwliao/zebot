const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pet', {
  glanceScreen: () => ipcRenderer.invoke('pet:screen-glance'),
  parachuteMeta: () => ipcRenderer.invoke('pet:parachute-meta'),
  onParachuteMeta(callback) {
    const listener = (_event, meta) => callback(meta);
    ipcRenderer.on('pet:parachute-meta', listener);
    return () => ipcRenderer.removeListener('pet:parachute-meta', listener);
  },
  onUpdate(callback) {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on('pet:update', listener);
    return () => ipcRenderer.removeListener('pet:update', listener);
  },
  onCharacter(callback) {
    const listener = (_event, character) => callback(character);
    ipcRenderer.on('pet:character', listener);
    return () => ipcRenderer.removeListener('pet:character', listener);
  },
  onMotion(callback) {
    const listener = (_event, word) => callback(word);
    ipcRenderer.on('pet:motion', listener);
    return () => ipcRenderer.removeListener('pet:motion', listener);
  },
  selectCharacter(character) {
    return ipcRenderer.invoke('pet:select-character', character);
  },
  setHit(hit) {
    ipcRenderer.send('pet:hit', Boolean(hit));
  },
  onHitReset(callback) {
    const listener = () => callback();
    ipcRenderer.on('pet:hit-reset', listener);
    return () => ipcRenderer.removeListener('pet:hit-reset', listener);
  },
  input(event) {
    ipcRenderer.send('pet:input', event);
  },
  menu() {
    ipcRenderer.send('pet:menu');
  },
  openChat() { ipcRenderer.send('pet:open-chat'); },
  setScale(value) { return ipcRenderer.invoke('pet:set-scale', value); },
  anchor(value) { ipcRenderer.send('pet:anchor', value); },
  onControl(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('pet:control', listener);
    return () => ipcRenderer.removeListener('pet:control', listener);
  },
  onGravity(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('pet:gravity', listener);
    return () => ipcRenderer.removeListener('pet:gravity', listener);
  },
  onScale(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('pet:scale', listener);
    return () => ipcRenderer.removeListener('pet:scale', listener);
  },
  onDisplays(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('pet:displays', listener);
    return () => ipcRenderer.removeListener('pet:displays', listener);
  },
  onPanel(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('pet:panel', listener);
    return () => ipcRenderer.removeListener('pet:panel', listener);
  },
  quit() {
    ipcRenderer.send('pet:quit');
  },
  config() {
    return ipcRenderer.invoke('pet:config');
  },
  saveCalibration(calibration) {
    return ipcRenderer.invoke('pet:save-calibration', calibration);
  },
});

const companionMethods = [
  'bootstrap', 'threads', 'read', 'select', 'create', 'send', 'interrupt', 'answer',
  'choose-folder', 'choose-images', 'import-attachment', 'remove-attachment', 'transcribe', 'settings',
  'connect', 'disconnect', 'search-workspaces', 'use-workspace', 'hide',
  'api-settings', 'api-test', 'api-models', 'open-external', 'memory-clear',
  'update-status', 'update-check', 'update-download', 'update-install', 'update-open-release',
];
const companionApi = Object.fromEntries(companionMethods.map((method) => [method, (payload) => ipcRenderer.invoke(`companion:${method}`, payload)]));
companionApi.onEvent = (callback) => {
  const listener = (_event, message) => callback(message);
  ipcRenderer.on('companion:event', listener);
  return () => ipcRenderer.removeListener('companion:event', listener);
};
contextBridge.exposeInMainWorld('companion', companionApi);

