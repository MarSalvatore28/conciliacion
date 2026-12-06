import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {leerCsv, aCentavos, aFecha, detectarColumnas, aMovimientos, conciliar, estadoDeConciliacion, aCsv, motivoBanco, motivoLibro, sugerencias} from '../public/motor.js';

const archivo = n => readFileSync(new URL(`../public/ejemplo/${n}`, import.meta.url), 'utf8');
const mov = (id, fecha, monto, descripcion = '', referencia = '') => ({id, fecha, monto, descripcion, referencia});

test('montos en los formatos que exportan bancos y sistemas contables', () => {
  assert.equal(aCentavos('1.234,56'), 123456);
  assert.equal(aCentavos('1,234.56'), 123456);
  assert.equal(aCentavos('$ 1.234,56'), 123456);
  assert.equal(aCentavos('-12,5'), -1250);
  assert.equal(aCentavos('(12.50)'), -1250);
  assert.equal(aCentavos('12.50-'), -1250);
  assert.equal(aCentavos('1.234'), 123400);
  assert.equal(aCentavos('1,234,567'), 123456700);
  assert.equal(aCentavos('0,41'), 41);
  assert.equal(aCentavos('860'), 86000);
  assert.equal(aCentavos(''), null);
  assert.equal(aCentavos('abc'), null);
  assert.equal(aCentavos(0.1 + 0.2), 30);
});

test('fechas', () => {
  assert.equal(aFecha('03/11/2026'), '2026-11-03');
  assert.equal(aFecha('3-11-26'), '2026-11-03');
  assert.equal(aFecha('2026-11-03'), '2026-11-03');
  assert.equal(aFecha('03.11.2026 10:15'), '2026-11-03');
  assert.equal(aFecha('31/02/2026'), null);
  assert.equal(aFecha('hola'), null);
});

test('CSV: separador, comillas, líneas de título y BOM', () => {
  const t = '﻿ESTADO DE CUENTA\r\nCuenta 123\r\n\r\nFecha,Detalle,Valor\r\n01/11/2026,"PAGO, CHEQUE ""5""","1,000.00"\r\n';
  const r = leerCsv(t);
  assert.equal(r.separador, ',');
  assert.deepEqual(r.columnas, ['Fecha', 'Detalle', 'Valor']);
  assert.deepEqual(r.filas, [['01/11/2026', 'PAGO, CHEQUE "5"', '1,000.00']]);
  assert.equal(leerCsv('a;b;c\n1;2,5;3').separador, ';');
});

test('detecta las columnas del extracto y del mayor', () => {
  assert.deepEqual(detectarColumnas(['Fecha', 'Documento', 'Descripción', 'Débito', 'Crédito', 'Saldo']),
    {saldo: 5, fecha: 0, debito: 3, credito: 4, referencia: 1, descripcion: 2});
  assert.deepEqual(detectarColumnas(['Fecha', 'Comprobante', 'Concepto', 'Debe', 'Haber', 'Saldo']),
    {saldo: 5, fecha: 0, debito: 4, credito: 3, referencia: 1, descripcion: 2});
  assert.deepEqual(detectarColumnas(['Fecha', 'Concepto', 'Valor']), {fecha: 0, monto: 2, descripcion: 1});
});

test('convierte filas en movimientos y avisa cuáles descartó', () => {
  const {movimientos, descartadas} = aMovimientos(
    [['01/11/2026', 'A', '10,00', ''], ['TOTAL', '', '', ''], ['02/11/2026', 'B', '', '5,50']],
    {fecha: 0, descripcion: 1, credito: 2, debito: 3}, 'b');
  assert.deepEqual(movimientos.map(m => [m.id, m.monto]), [['b1', 1000], ['b3', -550]]);
  assert.deepEqual(descartadas, [2]);
});

test('empareja por referencia aunque la fecha esté lejos', () => {
  const r = conciliar([mov('b1', '2026-11-20', -86000, 'PAGO CHEQUE 001245')], [mov('l1', '2026-11-05', -86000, 'Cheque 001245 Pinto')]);
  assert.equal(r.pares.length, 1);
  assert.equal(r.pares[0].tipo, 'referencia');
});

test('dos pagos iguales: cada uno con el de su fecha', () => {
  const banco = [mov('b1', '2026-11-10', -420000), mov('b2', '2026-11-28', -420000)];
  const libro = [mov('l2', '2026-11-28', -420000), mov('l1', '2026-11-10', -420000)];
  const r = conciliar(banco, libro);
  const par = id => r.pares.find(p => p.banco[0].id === id).libro[0].id;
  assert.equal(par('b1'), 'l1');
  assert.equal(par('b2'), 'l2');
});

test('no empareja fuera de la tolerancia de días', () => {
  const r = conciliar([mov('b1', '2026-11-20', 5000)], [mov('l1', '2026-11-01', 5000)], {dias: 3});
  assert.equal(r.pares.length, 0);
  assert.equal(r.pendientesBanco.length, 1);
});

test('un depósito del banco que en libros son dos cobros, y al revés', () => {
  const r = conciliar([mov('b1', '2026-11-07', 85800)], [mov('l1', '2026-11-06', 34575), mov('l2', '2026-11-06', 51225), mov('l3', '2026-11-06', 9999)]);
  assert.equal(r.pares[0].tipo, 'agrupado');
  assert.deepEqual(r.pares[0].libro.map(m => m.id).sort(), ['l1', 'l2']);
  assert.deepEqual(r.pendientesLibro.map(m => m.id), ['l3']);

  const r2 = conciliar([mov('b1', '2026-11-24', 150000), mov('b2', '2026-11-24', 150000)], [mov('l1', '2026-11-24', 300000)]);
  assert.equal(r2.pares.length, 1);
  assert.equal(r2.pares[0].banco.length, 2);
});

test('explica por qué queda pendiente cada movimiento', () => {
  assert.equal(motivoBanco(mov('b', '', -350, 'COSTO MANTENIMIENTO CUENTA')).codigo, 'nd_comision');
  assert.equal(motivoBanco(mov('b', '', -6, 'IVA COMISION')).codigo, 'nd_comision');
  assert.equal(motivoBanco(mov('b', '', -1200, 'DEBITO SRI ISD')).codigo, 'nd_impuesto');
  assert.equal(motivoBanco(mov('b', '', 184, 'INTERESES GANADOS')).codigo, 'nc_interes');
  assert.equal(motivoLibro(mov('l', '', -235000, 'Cheque 001247 Ferro Insumos')).codigo, 'cheque_girado');
  assert.equal(motivoLibro(mov('l', '', 164020, 'Depósito de ventas')).codigo, 'deposito_transito');
});

test('el ejemplo completo concilia y los saldos ajustados cuadran al centavo', () => {
  const leer = (n, p) => { const c = leerCsv(archivo(n)); return aMovimientos(c.filas, detectarColumnas(c.columnas), p).movimientos; };
  const banco = leer('extracto-banco-noviembre.csv', 'b'), libro = leer('mayor-bancos-noviembre.csv', 'l');
  assert.equal(banco.length, 20);
  assert.equal(libro.length, 17);

  const r = conciliar(banco, libro);
  assert.deepEqual(r.pendientesBanco.map(m => m.descripcion).sort(),
    ['COMISION TRANSFERENCIA INTERBANCARIA', 'COSTO MANTENIMIENTO CUENTA', 'INTERESES GANADOS', 'IVA COMISION', 'TRANSFERENCIA RECIBIDA JUAN CARLOS PENA']);
  assert.deepEqual(r.pendientesLibro.map(m => m.motivo.codigo).sort(), ['cheque_girado', 'deposito_transito']);
  assert.deepEqual(r.pares.map(p => p.tipo).sort(), [...Array(8).fill('monto'), 'agrupado', 'agrupado', ...Array(4).fill('referencia')].sort());

  const e = estadoDeConciliacion(r, {saldoBanco: 459999, saldoLibro: 361732});
  assert.equal(e.banco.ajustado, 389019);
  assert.equal(e.libro.ajustado, 389019);
  assert.equal(e.diferencia, 0);
});

test('si los saldos no cuadran con los movimientos, la diferencia queda a la vista', () => {
  const r = conciliar([mov('b1', '2026-11-03', -10000)], [mov('l1', '2026-11-03', -1000)]);
  const e = estadoDeConciliacion(r, {saldoBanco: 90000, saldoLibro: 99500});
  assert.equal(e.diferencia, -500);
});

test('sugiere errores de digitación: cifras invertidas o un cero de más', () => {
  const r = conciliar([mov('b1', '2026-11-03', -45630, 'PAGO CHEQUE'), mov('b2', '2026-11-05', -12000)],
    [mov('l1', '2026-11-03', -46530, 'Cheque proveedor'), mov('l2', '2026-11-05', -1200)]);
  const s = sugerencias(r);
  assert.equal(s.length, 2);
  assert.deepEqual(s.map(x => x.tipo).sort(), ['cero', 'transposicion']);
  assert.equal(sugerencias(conciliar([mov('b1', '2026-11-03', -100)], [mov('l1', '2026-11-03', -777)])).length, 0);
});

test('exporta a CSV con punto y coma y coma decimal', () => {
  const r = conciliar([mov('b1', '2026-11-03', -86000, 'PAGO; CHEQUE')], []);
  const csv = aCsv(r);
  assert.match(csv, /^estado;tipo;origen/);
  assert.match(csv, /"PAGO; CHEQUE";-860,00/);
});
