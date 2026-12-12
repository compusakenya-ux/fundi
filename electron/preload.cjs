'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('fundiSenaDesktop', {
  isDesktop: true,
  platform: process.platform,
});
