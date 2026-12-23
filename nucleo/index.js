'use strict';
// Núcleo: decidir y calcular huellas. No escribe en disco.
const { cargarReglas } = require('./reglas');
const { decidir } = require('./decidir');
const { huella, cambios } = require('./huella');

module.exports = { cargarReglas, decidir, huella, cambios };
