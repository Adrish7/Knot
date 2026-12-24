const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('knot', {
  load: () => ipcRenderer.invoke('knot:load'),
  save: (data, syncState) => ipcRenderer.invoke('knot:save', data, syncState),
  saveSync: (data, syncState) => ipcRenderer.sendSync('knot:save-sync', data, syncState),
  syncSetup: () => ipcRenderer.invoke('knot:sync-setup'),
  saveSyncState: (state) => ipcRenderer.invoke('knot:save-sync-state', state),
  exportData: (data) => ipcRenderer.invoke('knot:export', data),
  importData: () => ipcRenderer.invoke('knot:import'),
  snapshotBeforeImport: () => ipcRenderer.invoke('knot:snapshot-before-import'),
  setTheme: (theme) => ipcRenderer.invoke('knot:set-theme', theme),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('knot:set-launch-at-login', enabled),
  keepAwake: (enabled) => ipcRenderer.invoke('knot:keep-awake', enabled),
  version: () => ipcRenderer.invoke('knot:version'),
  checkForUpdate: (force) => ipcRenderer.invoke('knot:check-for-update', force),
  installUpdate: () => ipcRenderer.invoke('knot:install-update'),
  onUpdateProgress: (callback) => {
    const listener = (_event, progress) => callback(progress)
    ipcRenderer.on('knot:update-progress', listener)
    return () => ipcRenderer.removeListener('knot:update-progress', listener)
  },
})
