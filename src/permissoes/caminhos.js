'use strict';
const path = require('node:path');

/** Módulo de caminhos da plataforma (injetável em testes: 'win32' | 'posix'). */
function modulo(plataforma) {
  return plataforma === 'win32' ? path.win32 : path.posix;
}

module.exports = { modulo };
