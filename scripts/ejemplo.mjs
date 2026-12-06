// Genera los archivos de ejemplo de public/ejemplo/: una ferretería ficticia, noviembre de 2026.
// Uso: node scripts/ejemplo.mjs
import {writeFileSync} from 'node:fs';

const INICIAL = 12450;
const banco = [
  ['03/11/2026', '88412', 'TRANSF. INTERBANCARIA ENVIADA 88412', -3480.50],
  ['03/11/2026', '501193', 'COMISION TRANSFERENCIA INTERBANCARIA', -0.41],
  ['03/11/2026', '501194', 'IVA COMISION', -0.06],
  ['04/11/2026', '730015', 'TRANSFERENCIA RECIBIDA COMERCIAL ANDINA', 1250],
  ['06/11/2026', '730102', 'TRANSFERENCIA RECIBIDA CONSTRUCTORA RIOS', 2100],
  ['07/11/2026', '001245', 'PAGO CHEQUE 001245', -860],
  ['07/11/2026', '210334', 'DEPOSITO EN EFECTIVO', 858],
  ['10/11/2026', '3321', 'PAGO NOMINA LOTE 3321', -4200],
  ['14/11/2026', '001246', 'PAGO CHEQUE 001246', -415.30],
  ['15/11/2026', '730377', 'TRANSFERENCIA RECIBIDA INMOBILIARIA SOL', 1780],
  ['17/11/2026', '640021', 'DEBITO IESS PLANILLAS', -1136.42],
  ['19/11/2026', '640188', 'DEBITO SRI FORMULARIO 104', -928.66],
  ['20/11/2026', '501620', 'COSTO MANTENIMIENTO CUENTA', -3.50],
  ['24/11/2026', '730610', 'TRANSFERENCIA RECIBIDA CONSTRUCTORA RIOS', 1500],
  ['24/11/2026', '730611', 'TRANSFERENCIA RECIBIDA CONSTRUCTORA RIOS', 1500],
  ['25/11/2026', '88790', 'TRANSFERENCIA ENVIADA ARRIENDO', -1200],
  ['26/11/2026', '730702', 'TRANSFERENCIA RECIBIDA JUAN CARLOS PENA', 275],
  ['28/11/2026', '3398', 'PAGO NOMINA LOTE 3398', -4200],
  ['28/11/2026', '001248', 'PAGO CHEQUE 001248', -690],
  ['30/11/2026', '900001', 'INTERESES GANADOS', 1.84]
];
const libro = [
  ['03/11/2026', 'CI-101', 'Cobro factura 001-001-000245 Comercial Andina', 1250],
  ['03/11/2026', 'CE-201', 'Pago a Aceros del Litoral, transferencia 88412', -3480.50],
  ['05/11/2026', 'CE-202', 'Cheque 001245 Distribuidora Pinto', -860],
  ['06/11/2026', 'CI-102', 'Cobro factura 247 Constructora Ríos', 2100],
  ['06/11/2026', 'CI-103', 'Cobro factura 248 Martha Vera', 345.75],
  ['06/11/2026', 'CI-104', 'Cobro factura 249 Taller Morán', 512.25],
  ['10/11/2026', 'CE-203', 'Nómina primera quincena', -4200],
  ['12/11/2026', 'CE-204', 'Cheque 001246 Servicios Eléctricos Mora', -415.30],
  ['14/11/2026', 'CI-105', 'Cobro factura 252 Inmobiliaria Sol', 1780],
  ['17/11/2026', 'CE-205', 'Aportes IESS octubre', -1136.42],
  ['19/11/2026', 'CE-206', 'IVA octubre, formulario 104', -928.66],
  ['21/11/2026', 'CE-207', 'Cheque 001247 Ferro Insumos', -2350],
  ['24/11/2026', 'CI-106', 'Cobro factura 255 Constructora Ríos', 3000],
  ['25/11/2026', 'CE-208', 'Arriendo del local, noviembre', -1200],
  ['27/11/2026', 'CE-210', 'Cheque 001248 Plásticos del Guayas', -690],
  ['28/11/2026', 'CE-209', 'Nómina segunda quincena', -4200],
  ['30/11/2026', 'CI-107', 'Depósito de ventas en efectivo del 29 y 30', 1640.20]
];

const en = n => n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const es = n => n.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2});

// Extracto como lo exporta un banco: líneas de título, comas, montos con punto decimal entre comillas
let saldo = INICIAL;
const filasBanco = banco.map(([f, d, t, m]) => {
  saldo = Math.round((saldo + m) * 100) / 100;
  return [f, d, t, m < 0 ? `"${en(-m)}"` : '', m > 0 ? `"${en(m)}"` : '', `"${en(saldo)}"`].join(',');
});
writeFileSync(new URL('../public/ejemplo/extracto-banco-noviembre.csv', import.meta.url),
  ['ESTADO DE CUENTA CORRIENTE', 'Cuenta: 0000-000000 · Ferretería El Ceibo (ficticia)', 'Periodo: 01/11/2026 al 30/11/2026', '',
    'Fecha,Documento,Descripción,Débito,Crédito,Saldo', ...filasBanco].join('\r\n') + '\r\n');
console.log('saldo final banco', saldo);

// Mayor de la cuenta Bancos como lo exporta un sistema contable: punto y coma, coma decimal
saldo = INICIAL;
const filasLibro = libro.map(([f, c, t, m]) => {
  saldo = Math.round((saldo + m) * 100) / 100;
  return [f, c, t, m > 0 ? es(m) : '', m < 0 ? es(-m) : '', es(saldo)].join(';');
});
writeFileSync(new URL('../public/ejemplo/mayor-bancos-noviembre.csv', import.meta.url),
  ['Fecha;Comprobante;Concepto;Debe;Haber;Saldo', ...filasLibro].join('\r\n') + '\r\n');
console.log('saldo final libros', saldo);
