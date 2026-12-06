import {leerCsv, detectarColumnas, aMovimientos, aCentavos, conciliar, estadoDeConciliacion, sugerencias, aCsv} from './motor.js';

const $ = s => document.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const dinero = c => (c < 0 ? '−' : '') + '$' + (Math.abs(c) / 100).toLocaleString('es-EC', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const fechaCorta = f => f.split('-').reverse().join('/');

const CAMPOS = [
  ['fecha', 'Fecha'], ['descripcion', 'Descripción'], ['referencia', 'Referencia'],
  ['monto', 'Monto con signo'], ['credito', 'Entradas (crédito / debe)'], ['debito', 'Salidas (débito / haber)'], ['saldo', 'Saldo']
];
const datos = {banco: null, libro: null};
let resultado = null, pestana = 'banco';

// ---------------------------------------------------------------- carga de archivos

async function leerArchivo(archivo) {
  if (/\.xlsx?$/i.test(archivo.name)) {
    // Excel: se carga la librería de SheetJS solo cuando hace falta
    const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const libro = XLSX.read(await archivo.arrayBuffer(), {cellDates: false});
    return XLSX.utils.sheet_to_csv(libro.Sheets[libro.SheetNames[0]], {FS: ';', rawNumbers: false});
  }
  const bytes = await archivo.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  // Muchos sistemas exportan en Windows-1252: si hay caracteres rotos, se vuelve a leer así
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

function cargar(lado, nombre, texto) {
  const csv = leerCsv(texto);
  if (!csv.columnas.length || !csv.filas.length) throw new Error(`No encontramos una tabla en ${nombre}.`);
  datos[lado] = {nombre, ...csv, mapeo: detectarColumnas(csv.columnas)};
  pintarArchivo(lado);
  revisarListo();
}

function pintarArchivo(lado) {
  const d = datos[lado], caja = $(lado === 'banco' ? '#cajaBanco' : '#cajaLibro');
  const det = caja.querySelector('.detalle-archivo');
  const {movimientos, descartadas} = aMovimientos(d.filas, d.mapeo);
  const saldoFinal = d.mapeo.saldo !== undefined ? aCentavos([...d.filas].reverse().find(f => aCentavos(f[d.mapeo.saldo]) !== null)?.[d.mapeo.saldo]) : null;
  if (d.saldo === undefined || d.saldoAuto) { d.saldo = saldoFinal; d.saldoAuto = true; }
  const opciones = sel => `<option value="">—</option>` + d.columnas.map((c, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(c)}</option>`).join('');
  det.hidden = false;
  caja.classList.add('cargado');
  det.innerHTML = `
    <p class="nombre"><b>${esc(d.nombre)}</b> · ${movimientos.length} movimientos${descartadas.length ? ` · ${descartadas.length} filas sin fecha o sin monto (totales, títulos)` : ''}</p>
    <div class="mapeo">${CAMPOS.map(([k, t]) => `<label>${t}<select data-campo="${k}">${opciones(d.mapeo[k])}</select></label>`).join('')}</div>
    <label class="saldo">Saldo final ${lado === 'banco' ? 'según el banco' : 'según libros'}
      <input inputmode="decimal" data-saldo value="${d.saldo !== null && d.saldo !== undefined ? (d.saldo / 100).toFixed(2) : ''}" placeholder="0.00">
    </label>
    <table class="vista"><tbody>${movimientos.slice(0, 3).map(m =>
      `<tr><td>${fechaCorta(m.fecha)}</td><td>${esc(m.descripcion)}</td><td class="num ${m.monto < 0 ? 'neg' : ''}">${dinero(m.monto)}</td></tr>`).join('')}</tbody></table>`;
  $$('select[data-campo]', det).forEach(s => s.onchange = () => {
    const v = s.value === '' ? undefined : Number(s.value);
    if (v === undefined) delete d.mapeo[s.dataset.campo]; else d.mapeo[s.dataset.campo] = v;
    if (s.dataset.campo === 'monto' && v !== undefined) { delete d.mapeo.credito; delete d.mapeo.debito; }
    if ((s.dataset.campo === 'credito' || s.dataset.campo === 'debito') && v !== undefined) delete d.mapeo.monto;
    pintarArchivo(lado);
    revisarListo();
  });
  det.querySelector('[data-saldo]').oninput = e => { d.saldo = aCentavos(e.target.value); d.saldoAuto = false; };
}

function revisarListo() {
  const ok = l => datos[l] && datos[l].mapeo.fecha !== undefined && (datos[l].mapeo.monto !== undefined || datos[l].mapeo.credito !== undefined || datos[l].mapeo.debito !== undefined);
  $('#conciliar').disabled = !(ok('banco') && ok('libro'));
}

function prepararCaja(caja) {
  const lado = caja.dataset.lado, input = caja.querySelector('input[type=file]'), zona = caja.querySelector('.soltar');
  const abrir = async archivo => {
    $('#error').textContent = '';
    try { cargar(lado, archivo.name, await leerArchivo(archivo)); }
    catch (e) { $('#error').textContent = e.message || 'No se pudo leer el archivo.'; }
  };
  input.onchange = () => input.files[0] && abrir(input.files[0]);
  zona.ondragover = e => { e.preventDefault(); zona.classList.add('encima'); };
  zona.ondragleave = () => zona.classList.remove('encima');
  zona.ondrop = e => { e.preventDefault(); zona.classList.remove('encima'); e.dataTransfer.files[0] && abrir(e.dataTransfer.files[0]); };
}
$$('.archivo').forEach(prepararCaja);

$('#usarEjemplo').onclick = async () => {
  const [b, l] = await Promise.all(['extracto-banco-noviembre.csv', 'mayor-bancos-noviembre.csv'].map(n => fetch(`ejemplo/${n}`).then(r => r.text())));
  cargar('banco', 'extracto-banco-noviembre.csv', b);
  cargar('libro', 'mayor-bancos-noviembre.csv', l);
  ejecutar();
};

// ---------------------------------------------------------------- conciliación

function ejecutar() {
  const banco = aMovimientos(datos.banco.filas, datos.banco.mapeo, 'b').movimientos;
  const libro = aMovimientos(datos.libro.filas, datos.libro.mapeo, 'l').movimientos;
  resultado = conciliar(banco, libro, {dias: Number($('#dias').value), agrupar: $('#agrupar').checked ? 3 : 1});
  resultado.estado = estadoDeConciliacion(resultado, {saldoBanco: datos.banco.saldo ?? 0, saldoLibro: datos.libro.saldo ?? 0});
  resultado.sinSaldos = datos.banco.saldo == null || datos.libro.saldo == null;
  resultado.sugerencias = sugerencias(resultado);
  pintarResultado();
  $('#resultado').hidden = false;
  $('#cifras').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
}
$('#conciliar').onclick = ejecutar;

function pintarResultado() {
  const r = resultado.resumen, e = resultado.estado;
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const cuadra = !resultado.sinSaldos && e.diferencia === 0;
  $('#cifras').innerHTML = `
    <div class="cifra"><b>${pct(r.conciliadosBanco, r.movimientosBanco)}%</b><span>del extracto conciliado (${r.conciliadosBanco} de ${r.movimientosBanco})</span></div>
    <div class="cifra"><b>${pct(r.conciliadosLibro, r.movimientosLibro)}%</b><span>del mayor conciliado (${r.conciliadosLibro} de ${r.movimientosLibro})</span></div>
    <div class="cifra"><b>${resultado.pendientesBanco.length + resultado.pendientesLibro.length}</b><span>movimientos por revisar</span></div>
    <div class="cifra ${resultado.sinSaldos ? '' : cuadra ? 'bien' : 'mal'}"><b>${resultado.sinSaldos ? '—' : cuadra ? 'Cuadra' : dinero(e.diferencia)}</b>
      <span>${resultado.sinSaldos ? 'escribe los saldos finales para comparar' : cuadra ? 'los saldos conciliados coinciden' : 'diferencia sin explicar'}</span></div>`;

  const fila = (t, v, clase = '') => `<tr class="${clase}"><td>${t}</td><td class="num">${dinero(clase ? v : Math.abs(v))}</td></tr>`;
  $('#estado').innerHTML = `
    <table><caption>Banco</caption><tbody>
      ${fila('Saldo según el extracto', e.banco.saldo, 'base')}
      ${fila('Más: depósitos en tránsito', e.banco.depositosEnTransito)}
      ${fila('Menos: cheques y pagos no cobrados', e.banco.chequesNoCobrados)}
      ${fila('Saldo conciliado', e.banco.ajustado, 'total')}
    </tbody></table>
    <table><caption>Libros</caption><tbody>
      ${fila('Saldo según el mayor', e.libro.saldo, 'base')}
      ${fila('Más: créditos del banco sin registrar', e.libro.creditosSinRegistrar)}
      ${fila('Menos: débitos del banco sin registrar', e.libro.debitosSinRegistrar)}
      ${fila('Saldo conciliado', e.libro.ajustado, 'total')}
    </tbody></table>
    <p class="veredicto ${resultado.sinSaldos ? '' : cuadra ? 'bien' : 'mal'}">${resultado.sinSaldos
      ? 'Falta el saldo final de uno de los archivos: escríbelo arriba y vuelve a conciliar.'
      : cuadra ? 'Los dos saldos conciliados coinciden al centavo. Lo pendiente explica toda la diferencia.'
      : `Queda una diferencia de <b>${dinero(e.diferencia)}</b> que los pendientes no explican. Revisa los saldos iniciales, movimientos de otros meses o errores de digitación.`}</p>`;

  $('#sugerencias').innerHTML = resultado.sugerencias.length ? `<div class="pistas"><h3>Posibles errores de digitación</h3>${resultado.sugerencias.map(s => `
    <p>${s.texto}: en el banco <b>${dinero(s.banco.monto)}</b> el ${fechaCorta(s.banco.fecha)} (${esc(s.banco.descripcion)}) y en libros
    <b>${dinero(s.libro.monto)}</b> el ${fechaCorta(s.libro.fecha)} (${esc(s.libro.descripcion)}).</p>`).join('')}</div>` : '';

  $('#nBanco').textContent = resultado.pendientesBanco.length;
  $('#nLibro').textContent = resultado.pendientesLibro.length;
  $('#nPares').textContent = resultado.pares.length;
  pintarDetalle();
}

const TIPOS = {referencia: 'Por referencia', monto: 'Por monto y fecha', agrupado: 'Agrupado'};

function pintarDetalle() {
  $$('.pestanas button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.p === pestana)));
  const linea = m => `<td>${fechaCorta(m.fecha)}</td><td class="ref">${esc(m.referencia)}</td><td>${esc(m.descripcion)}</td><td class="num ${m.monto < 0 ? 'neg' : ''}">${dinero(m.monto)}</td>`;
  const pendientes = lista => lista.length ? `<table class="tabla"><thead><tr><th>Fecha</th><th>Ref.</th><th>Descripción</th><th class="num">Monto</th><th>Qué es</th></tr></thead><tbody>${
    lista.map(m => `<tr>${linea(m)}<td><span class="motivo ${m.motivo.codigo}">${m.motivo.texto}</span></td></tr>`).join('')}</tbody></table>`
    : '<p class="vacio">No hay nada pendiente de este lado.</p>';
  if (pestana === 'banco') $('#detalle').innerHTML = `<p class="ayuda">Están en el extracto y no en libros. Normalmente hay que registrarlos en la contabilidad.</p>${pendientes(resultado.pendientesBanco)}`;
  else if (pestana === 'libro') $('#detalle').innerHTML = `<p class="ayuda">Están en libros y el banco todavía no los refleja. Se esperan en el próximo extracto.</p>${pendientes(resultado.pendientesLibro)}`;
  else $('#detalle').innerHTML = `<div class="pares">${resultado.pares.map(p => `
    <div class="par">
      <div class="par-cab"><span class="tipo ${p.tipo}">${TIPOS[p.tipo]}</span>${p.dias ? `<span>${p.dias} día${p.dias > 1 ? 's' : ''} de diferencia</span>` : '<span>mismo día</span>'}<b class="num">${dinero(p.monto)}</b></div>
      <table class="tabla mini"><tbody>
        ${p.banco.map(m => `<tr><th>Banco</th>${linea(m)}</tr>`).join('')}
        ${p.libro.map(m => `<tr><th>Libros</th>${linea(m)}</tr>`).join('')}
      </tbody></table>
    </div>`).join('')}</div>`;
}
$$('.pestanas button').forEach(b => b.onclick = () => { pestana = b.dataset.p; pintarDetalle(); });

$('#exportar').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + aCsv(resultado)], {type: 'text/csv;charset=utf-8'}));
  a.download = 'conciliacion.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#imprimir').onclick = () => print();
