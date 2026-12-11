const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('repairShopDesktop', {
  platform: 'windows-electron',
  prepareLoopbackOAuth: () => ipcRenderer.invoke('oauth:prepare-loopback'),
  openExternalAndWaitOAuth: (params) => ipcRenderer.invoke('oauth:open-and-wait', params),
  exchangeDesktopToken: (params) => ipcRenderer.invoke('oauth:exchange-token', params),
});
