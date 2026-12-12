'use strict';

// Vite bundles all renderer dependencies into dist/ and electron/main.cjs uses
// only Node/Electron built-ins, so runtime node_modules packaging is skipped.
module.exports = async function beforeBuild() {
  return false;
};
