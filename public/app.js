import {leerCsv, detectarColumnas, aMovimientos, aCentavos, conciliar, estadoDeConciliacion, sugerencias, aCsv} from './motor.js';

const $ = s => document.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const cifra = c => (Math.abs(c) / 100).toLocaleString('es-EC', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const monto = c => (c < 0 ? '−' : '') + cifra(c);
const dinero = c => (c < 0 ? '−' : '') + '$' + cifra(c);
const conSigno = c => (c < 0 ? '−' : '+') + cifra(c);
const fechaCorta = f => f.split('-').reverse().join('/');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = f => { const [a, m, d] = f.split('-').map(Number); return `${d} de ${MESES[m - 1]} de ${a}`; };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// Los bancos escriben en mayúsculas: el texto no se toca, solo se compone más chico y espaciado para que no grite ni se parta feo
const texto = t => {
  const limpio = esc(t), letras = String(t ?? '').replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  return letras.length >= 4 && letras === letras.toUpperCase() ? `<span class="mayus">${limpio}</span>` : limpio;
};

const CAMPOS = [
  ['fecha', 'Fecha'], ['descripcion', 'Descripción'], ['referencia', 'Referencia'],
  ['monto', 'Monto con signo'], ['credito', 'Entradas (crédito / debe)'], ['debito', 'Salidas (débito / haber)'], ['saldo', 'Saldo']
];
const datos = {banco: null, libro: null};
let resultado = null, pestana = 'banco', puenteAbierto = false;

// ---------------------------------------------------------------- carga de archivos

// SheetJS se descarga solo la primera vez que llega un Excel; si falla, el siguiente intento vuelve a probar
const LECTOR_EXCEL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
let lectorExcel = null, lectorListo = false;
const cargarLectorExcel = () => lectorExcel ??= Promise.race([
  import(LECTOR_EXCEL),
  new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), 30000))
]).then(m => { lectorListo = true; return m; }, e => { lectorExcel = null; throw e; });

async function leerArchivo(archivo, alEmpezarExcel, lado) {
  const nombre = archivo.name;
  if (/\.pdf$/i.test(nombre)) throw new Error(`«${nombre}» es un PDF y no se puede leer como tabla. ${lado === 'libro'
    ? 'Exporta el mayor en Excel o CSV desde el sistema contable.' : 'Descarga el extracto en Excel o CSV desde la banca en línea.'}`);
  if (!/\.(csv|txt|tsv|xlsx?)$/i.test(nombre) && archivo.type && !/text|csv|sheet|excel/.test(archivo.type)) {
    throw new Error(`«${nombre}» no parece una hoja de cálculo. Usa un archivo CSV, TXT o Excel exportado del banco o del sistema contable.`);
  }
  if (/\.xlsx?$/i.test(nombre)) {
    // Excel: se carga la librería de SheetJS solo cuando hace falta
    alEmpezarExcel?.();
    let XLSX;
    try { XLSX = await cargarLectorExcel(); }
    catch (e) {
      throw new Error(e?.message === 'tiempo'
        ? 'El lector de Excel está tardando demasiado en descargarse. Revisa la conexión y vuelve a intentar, o guarda el archivo como CSV.'
        : 'Para leer Excel hace falta conexión a internet la primera vez. Vuelve a intentar con conexión o guarda el archivo como CSV.');
    }
    let libro;
    // Las fechas con el formato corto de Excel salen como m/d/yy (Estados Unidos); se piden en dd/mm/aaaa
    try { libro = XLSX.read(await archivo.arrayBuffer(), {cellDates: false, dateNF: 'dd/mm/yyyy'}); }
    catch { throw new Error(`No se pudo abrir «${nombre}» como Excel. Si tiene contraseña, quítasela; si no, ábrelo y guárdalo de nuevo, o expórtalo como CSV.`); }
    const hoja = libro.Sheets[libro.SheetNames[0]];
    if (!hoja) throw new Error(`«${nombre}» no tiene hojas con datos.`);
    return XLSX.utils.sheet_to_csv(hoja, {FS: ';', rawNumbers: false});
  }
  const bytes = await archivo.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  // Muchos sistemas exportan en Windows-1252: si hay caracteres rotos, se vuelve a leer así
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

function cargar(lado, nombre, texto) {
  const csv = leerCsv(texto);
  if (!csv.columnas.length || !csv.filas.length) {
    throw new Error(`No encontramos una tabla en «${nombre}». Debe tener una fila de títulos (Fecha, Descripción, Débito, Crédito…) y debajo los movimientos.`);
  }
  datos[lado] = {nombre, ...csv, mapeo: detectarColumnas(csv.columnas)};
  pintarArchivo(lado);
  revisarListo();
  marcarDesactualizado();
}

const cajaDe = lado => $(lado === 'banco' ? '#cajaBanco' : '#cajaLibro');

function pintarArchivo(lado) {
  const d = datos[lado], caja = cajaDe(lado);
  const det = caja.querySelector('.detalle-archivo');
  const {movimientos, descartadas} = aMovimientos(d.filas, d.mapeo);
  const saldoFinal = d.mapeo.saldo !== undefined ? aCentavos([...d.filas].reverse().find(f => aCentavos(f[d.mapeo.saldo]) !== null)?.[d.mapeo.saldo]) : null;
  if (d.saldo === undefined || d.saldoAuto) { d.saldo = saldoFinal; d.saldoAuto = true; }
  const opciones = sel => `<option value="">Ninguna</option>` + d.columnas.map((c, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const id = `saldo-${lado}`;
  const faltaFecha = d.mapeo.fecha === undefined;
  const faltaMonto = d.mapeo.monto === undefined && d.mapeo.credito === undefined && d.mapeo.debito === undefined;
  const aviso = faltaFecha ? 'Elige qué columna tiene la fecha.'
    : faltaMonto ? 'Elige la columna del monto, o las de entradas y salidas.'
    : !movimientos.length ? 'Con estas columnas no sale ningún movimiento. Revisa que la fecha y el monto sean las columnas correctas.' : '';

  caja.classList.add('cargado');
  caja.querySelector('.soltar-texto').innerHTML = `<b>${esc(d.nombre)}</b><span>${plural(movimientos.length, 'movimiento', 'movimientos')}${descartadas.length ? ` · ${plural(descartadas.length, 'fila omitida', 'filas omitidas')} (títulos o totales)` : ''}</span>`;
  caja.querySelector('.soltar-nota').innerHTML = '<u>Cambiar archivo</u>';
  det.hidden = false;
  det.innerHTML = `
    <div class="saldo">
      <label for="${id}">Saldo final según ${lado === 'banco' ? 'el banco' : 'libros'}</label>
      <input id="${id}" inputmode="decimal" autocomplete="off" aria-describedby="${id}-nota" data-saldo value="${d.saldo != null ? (d.saldo < 0 ? '-' : '') + cifra(d.saldo) : ''}" placeholder="Escribe el saldo">
      <p class="nota" id="${id}-nota" data-nota-saldo>${d.saldo == null ? 'El archivo no trae saldo. Escribe el saldo final del mes.' : d.saldoAuto ? 'Tomado de la última fila con saldo.' : 'Escrito a mano.'}</p>
    </div>
    <fieldset class="mapeo">
      <legend>Columnas reconocidas</legend>
      ${CAMPOS.map(([k, t]) => `<label><span title="${t}">${t}</span><select data-campo="${k}">${opciones(d.mapeo[k])}</select></label>`).join('')}
    </fieldset>
    ${aviso ? `<p class="error">${aviso}</p>` : ''}
    ${movimientos.length ? `<table class="vista"><caption>Primeros movimientos</caption><tbody>${movimientos.slice(0, 3).map(m =>
      `<tr><td class="fecha">${fechaCorta(m.fecha)}</td><td class="desc">${texto(m.descripcion)}</td><td class="num">${monto(m.monto)}</td></tr>`).join('')}</tbody></table>` : ''}`;

  $$('select[data-campo]', det).forEach(s => s.onchange = () => {
    const v = s.value === '' ? undefined : Number(s.value);
    if (v === undefined) delete d.mapeo[s.dataset.campo]; else d.mapeo[s.dataset.campo] = v;
    if (s.dataset.campo === 'monto' && v !== undefined) { delete d.mapeo.credito; delete d.mapeo.debito; }
    if ((s.dataset.campo === 'credito' || s.dataset.campo === 'debito') && v !== undefined) delete d.mapeo.monto;
    pintarArchivo(lado);
    revisarListo();
    marcarDesactualizado();
    det.querySelector(`select[data-campo="${s.dataset.campo}"]`)?.focus();
  });
  const entrada = det.querySelector('[data-saldo]'), nota = det.querySelector('[data-nota-saldo]');
  entrada.oninput = () => {
    d.saldo = aCentavos(entrada.value); d.saldoAuto = false;
    const malo = entrada.value.trim() !== '' && d.saldo === null;
    entrada.classList.toggle('invalido', malo);
    entrada.setAttribute('aria-invalid', String(malo));
    nota.textContent = malo ? 'No entendemos ese número. Escríbelo como 4599,99 o 4.599,99.' : entrada.value.trim() === '' ? 'Escribe el saldo final del mes.' : 'Escrito a mano.';
    nota.classList.toggle('error', malo);
    marcarDesactualizado();
  };
  entrada.onkeydown = e => {
    if (e.key === 'Enter' && !$('#conciliar').disabled && !entrada.classList.contains('invalido')) { e.preventDefault(); ejecutar(); }
  };
}

function revisarListo() {
  const ok = l => datos[l] && datos[l].mapeo.fecha !== undefined && (datos[l].mapeo.monto !== undefined || datos[l].mapeo.credito !== undefined || datos[l].mapeo.debito !== undefined);
  const listo = ok('banco') && ok('libro');
  $('#conciliar').disabled = !listo;
  $('#pista').textContent = listo ? '' : !datos.banco && !datos.libro ? 'Carga los dos archivos para conciliar.'
    : !datos.banco ? 'Falta el extracto del banco.' : !datos.libro ? 'Falta el mayor de la cuenta Bancos.' : 'Revisa las columnas marcadas arriba.';
}

function marcarDesactualizado() {
  if (resultado) $('#aviso').hidden = false;
}

function mostrarError(lado, texto) {
  const p = lado ? cajaDe(lado).querySelector('[data-error]') : $('#error');
  p.textContent = texto;
}

function estadoLectura(lado, texto) {
  cajaDe(lado).querySelector('[data-leyendo]').textContent = texto;
}

function prepararCaja(caja) {
  const lado = caja.dataset.lado, input = caja.querySelector('input[type=file]'), zona = caja.querySelector('.soltar');
  const textoZona = zona.querySelector('.soltar-texto'), notaZona = zona.querySelector('.soltar-nota');
  const abrir = async archivo => {
    if (caja.classList.contains('leyendo')) return;
    mostrarError(lado, '');
    // Mientras se descarga o se lee el Excel, la zona lo dice; si tarda menos de un instante no parpadea
    const antes = [textoZona.innerHTML, notaZona.innerHTML];
    let reloj;
    const empezar = () => { reloj = setTimeout(() => {
      caja.classList.add('leyendo'); zona.setAttribute('aria-busy', 'true'); input.disabled = true;
      textoZona.innerHTML = '<b>Leyendo el Excel…</b>';
      notaZona.textContent = lectorListo ? `«${archivo.name}»` : 'La primera vez se descarga el lector de Excel; puede tardar unos segundos.';
      estadoLectura(lado, 'Leyendo el Excel…');
    }, 150); };
    let listo = false;
    try { cargar(lado, archivo.name, await leerArchivo(archivo, empezar, lado)); listo = true; }
    catch (e) {
      if (caja.classList.contains('leyendo')) [textoZona.innerHTML, notaZona.innerHTML] = antes;
      mostrarError(lado, e.message || `No se pudo leer «${archivo.name}».`);
    } finally {
      clearTimeout(reloj);
      if (caja.classList.contains('leyendo')) estadoLectura(lado, listo ? `Listo: «${archivo.name}».` : '');
      caja.classList.remove('leyendo'); zona.removeAttribute('aria-busy'); input.disabled = false;
    }
  };
  input.onchange = () => { input.files[0] && abrir(input.files[0]); input.value = ''; };
  let capas = 0;
  zona.ondragenter = e => { e.preventDefault(); capas++; zona.classList.add('encima'); };
  zona.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
  zona.ondragleave = () => { if (--capas <= 0) { capas = 0; zona.classList.remove('encima'); } };
  zona.ondrop = e => {
    e.preventDefault(); capas = 0; zona.classList.remove('encima');
    const archivos = e.dataTransfer.files;
    if (archivos.length > 1) mostrarError(lado, `Soltaste ${archivos.length} archivos; se usa solo el primero, «${archivos[0].name}».`);
    archivos[0] && abrir(archivos[0]);
  };
}
$$('.archivo').forEach(prepararCaja);
// Si el archivo cae fuera de la zona, el navegador no debe abrirlo en lugar de la página
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

$('#usarEjemplo').onclick = async () => {
  mostrarError(null, ''); mostrarError('banco', ''); mostrarError('libro', '');
  try {
    const [b, l] = await Promise.all(['extracto-banco-noviembre.csv', 'mayor-bancos-noviembre.csv'].map(n => fetch(`ejemplo/${n}`).then(r => {
      if (!r.ok) throw new Error();
      return r.text();
    })));
    cargar('banco', 'extracto-banco-noviembre.csv', b);
    cargar('libro', 'mayor-bancos-noviembre.csv', l);
    ejecutar();
  } catch { mostrarError(null, 'No se pudo cargar el ejemplo. Revisa la conexión y vuelve a intentar.'); }
};
$('#dias').onchange = $('#agrupar').onchange = marcarDesactualizado;

// ---------------------------------------------------------------- conciliación

function ejecutar() {
  const banco = aMovimientos(datos.banco.filas, datos.banco.mapeo, 'b').movimientos;
  const libro = aMovimientos(datos.libro.filas, datos.libro.mapeo, 'l').movimientos;
  resultado = conciliar(banco, libro, {dias: Number($('#dias').value), agrupar: $('#agrupar').checked ? 3 : 1});
  resultado.estado = estadoDeConciliacion(resultado, {saldoBanco: datos.banco.saldo ?? 0, saldoLibro: datos.libro.saldo ?? 0});
  resultado.sinSaldos = datos.banco.saldo == null || datos.libro.saldo == null;
  resultado.sugerencias = sugerencias(resultado);
  resultado.corte = [...banco, ...libro].reduce((max, m) => m.fecha > max ? m.fecha : max, '');
  $('#aviso').hidden = true;
  $('#resultado').hidden = false;
  pintarResultado();
  const h = $('#hallazgo');
  h.focus({preventScroll: true});
  h.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
}
$('#conciliar').onclick = ejecutar;
$('#reconciliar').onclick = () => { if (!$('#conciliar').disabled) ejecutar(); else $('#subida').scrollIntoView(); };

function pintarResultado() {
  const r = resultado.resumen, e = resultado.estado;
  const pendientes = resultado.pendientesBanco.length + resultado.pendientesLibro.length;
  const cuadra = !resultado.sinSaldos && e.diferencia === 0;
  const hallazgo = $('#hallazgo');
  hallazgo.classList.toggle('cuadra', cuadra);
  hallazgo.classList.toggle('descuadre', !resultado.sinSaldos && !cuadra);

  $('#corte').textContent = resultado.corte ? `Corte al ${fechaLarga(resultado.corte)}` : '';
  if (resultado.sinSaldos) {
    const ambos = datos.banco.saldo == null && datos.libro.saldo == null;
    $('#titular').textContent = ambos ? 'Faltan los saldos finales' : 'Falta un saldo final';
    const faltan = ambos ? 'del banco y de libros' : datos.banco.saldo == null ? 'del banco' : 'de libros';
    const donde = ambos ? 'Escríbelos arriba, junto a cada archivo' : `Escríbelo arriba, junto ${datos.banco.saldo == null ? 'al extracto' : 'al mayor'}`;
    $('#bajada').textContent = `Sin el saldo final ${faltan} no se puede saber si cuadra. ${donde}, y vuelve a conciliar.`;
  } else if (cuadra) {
    $('#titular').innerHTML = 'Cuadra al centavo';
    const brecha = Math.abs(e.banco.saldo - e.libro.saldo);
    $('#bajada').textContent = brecha
      ? `Los ${plural(pendientes, 'pendiente explica', 'pendientes explican')} toda la diferencia de ${dinero(brecha)} entre el saldo del banco y el de libros. Los dos quedan en ${dinero(e.banco.ajustado)}.`
      : `El banco y libros terminan en ${dinero(e.banco.saldo)} y no hay pendientes que ajustar.`;
  } else {
    $('#titular').innerHTML = `Faltan <span class="acento">${dinero(Math.abs(e.diferencia))}</span> por explicar`;
    $('#bajada').textContent = `Con los pendientes, el banco queda en ${dinero(e.banco.ajustado)} y libros en ${dinero(e.libro.ajustado)}. Revisa los saldos finales, movimientos de otros meses o errores de digitación.`;
  }

  const fila = (t, v, clase = '') => `<div class="${clase}"><dt>${t}</dt><dd>${v}</dd></div>`;
  $('#cinta').innerHTML =
    fila('Conciliados del extracto', `${r.conciliadosBanco} de ${r.movimientosBanco}`) +
    fila('Conciliados del mayor', `${r.conciliadosLibro} de ${r.movimientosLibro}`) +
    fila('Por registrar en libros', resultado.pendientesBanco.length, resultado.pendientesBanco.length ? 'alerta' : '') +
    fila('En tránsito en el banco', resultado.pendientesLibro.length) +
    fila('Diferencia sin explicar', resultado.sinSaldos ? 'sin saldos' : dinero(Math.abs(e.diferencia)), `total ${resultado.sinSaldos ? '' : cuadra ? 'bien' : 'mal'}`);

  if (resultado.sinSaldos) pedirSaldos();
  else dibujarPuente();

  pintarEstado();

  $('#sugerencias').innerHTML = resultado.sugerencias.length ? `<div class="pistas">
    <h3>Posibles errores de digitación</h3>
    <div class="tabla-envoltura"><table class="tabla">
      <thead><tr><th>Qué parece</th><th>En el banco</th><th>En libros</th><th class="num">Diferencia</th></tr></thead>
      <tbody>${resultado.sugerencias.map(s => `<tr>
        <td>${esc(s.texto)}</td>
        <td><span class="cifra-linea">${monto(s.banco.monto)}</span> ${fechaCorta(s.banco.fecha)} · ${texto(s.banco.descripcion)}</td>
        <td><span class="cifra-linea">${monto(s.libro.monto)}</span> ${fechaCorta(s.libro.fecha)} · ${texto(s.libro.descripcion)}</td>
        <td class="num">${monto(s.diferencia)}</td></tr>`).join('')}</tbody>
    </table></div></div>` : '';

  $('#nBanco').textContent = resultado.pendientesBanco.length;
  $('#nLibro').textContent = resultado.pendientesLibro.length;
  $('#nPares').textContent = resultado.pares.length;
  $('#nBanco').classList.toggle('alerta', resultado.pendientesBanco.length > 0);
  $('#nLibro').classList.toggle('alerta', resultado.pendientesLibro.length > 0);
  pintarDetalle();
}

// ---------------------------------------------------------------- estado de conciliación

function pintarEstado() {
  const e = resultado.estado;
  $('#docFuente').textContent = `${resultado.corte ? `Al ${fechaLarga(resultado.corte)}. ` : ''}Extracto: ${datos.banco.nombre}. Mayor: ${datos.libro.nombre}.`;
  const item = m => `<span class="partida"><span class="p-fecha">${fechaCorta(m.fecha).slice(0, 5)}</span><span class="p-desc">${texto(m.descripcion || m.referencia)}</span></span>`;
  const grupo = (titulo, lista, total) => {
    if (!lista.length) return `<tr class="grupo vacio"><td>${titulo}</td><td></td><td class="num">—</td></tr>`;
    if (lista.length === 1) return `<tr class="grupo"><td colspan="3">${titulo}</td></tr>
      <tr class="item"><td>${item(lista[0])}</td><td></td><td class="num">${cifra(total)}</td></tr>`;
    return `<tr class="grupo"><td colspan="3">${titulo}</td></tr>` + lista.map((m, i) => `
      <tr class="item${i === lista.length - 1 ? ' ultimo' : ''}"><td>${item(m)}</td><td class="num det">${cifra(m.monto)}</td>
      <td class="num">${i === lista.length - 1 ? cifra(total) : ''}</td></tr>`).join('');
  };
  const falta = '<span class="falta">Falta el saldo</span>';
  const lado = (titulo, base, saldo, grupos, ajustado) => `
    <table class="libro">
      <caption>${titulo}</caption>
      <colgroup><col><col class="c-det"><col class="c-tot"></colgroup>
      <tbody>
        <tr class="base"><td>${base}</td><td></td><td class="num">${saldo == null ? falta : dinero(saldo)}</td></tr>
        ${grupos.map(g => grupo(...g)).join('')}
        <tr class="total"><td>Saldo conciliado</td><td></td><td class="num">${saldo == null ? '—' : dinero(ajustado)}</td></tr>
      </tbody>
    </table>`;
  const pb = resultado.pendientesBanco, pl = resultado.pendientesLibro;
  const cuadra = !resultado.sinSaldos && e.diferencia === 0;
  $('#estado').innerHTML =
    lado('Banco', 'Saldo según el extracto', datos.banco.saldo == null ? null : e.banco.saldo, [
      ['Más: depósitos en tránsito', pl.filter(m => m.monto > 0), e.banco.depositosEnTransito],
      ['Menos: cheques y pagos no cobrados', pl.filter(m => m.monto < 0), e.banco.chequesNoCobrados]
    ], e.banco.ajustado) +
    lado('Libros', 'Saldo según el mayor', datos.libro.saldo == null ? null : e.libro.saldo, [
      ['Más: créditos del banco sin registrar', pb.filter(m => m.monto > 0), e.libro.creditosSinRegistrar],
      ['Menos: débitos del banco sin registrar', pb.filter(m => m.monto < 0), e.libro.debitosSinRegistrar]
    ], e.libro.ajustado) +
    `<p class="diferencia ${resultado.sinSaldos ? '' : cuadra ? 'bien' : 'mal'}">
      <span>Diferencia entre los saldos conciliados</span>
      <b>${resultado.sinSaldos ? 'Faltan saldos' : cuadra ? 'Ninguna' : dinero(Math.abs(e.diferencia))}</b>
    </p>`;
}

// ---------------------------------------------------------------- puente de saldos

function pedirSaldos() {
  // Sin los dos saldos no hay puente: en su lugar, qué falta, dónde encontrarlo y un atajo al campo
  const faltan = ['banco', 'libro'].filter(l => datos[l].saldo == null);
  const al = resultado.corte ? ` al ${fechaLarga(resultado.corte)}` : '';
  const DONDE = {banco: `en el extracto, como saldo final${al}`, libro: `en el mayor de Bancos o en el balance de comprobación${al}`};
  const NOMBRE = {banco: 'Saldo final según el banco', libro: 'Saldo final según libros'};
  $('#puente figcaption').textContent = 'De cada saldo al saldo conciliado';
  $('#puenteAlternar').hidden = true;
  $('#puenteLienzo').innerHTML = `<div class="pide">
    <p class="pide-titulo">${faltan.length === 2 ? 'Faltan los dos saldos finales' : 'Falta un saldo final'} para dibujar el puente</p>
    <dl class="pide-lista">${['banco', 'libro'].map(l => `<div class="${faltan.includes(l) ? 'sin-saldo' : 'listo'}"><dt>${NOMBRE[l]}</dt><dd>${faltan.includes(l)
      ? `<button type="button" class="enlace" data-ir="${l}">Escribir el saldo</button>` : dinero(datos[l].saldo)}</dd></div>`).join('')}</dl>
    <ol class="pide-pasos">
      ${faltan.map(l => `<li>Busca el ${NOMBRE[l].toLowerCase()} ${DONDE[l]}.</li>`).join('')}
      <li>${faltan.length === 2 ? 'Escríbelos junto a cada archivo' : 'Escríbelo junto al archivo'} y ${matchMedia('(hover: none) and (pointer: coarse)').matches ? 'toca' : 'pulsa Enter o'} «Volver a conciliar».</li>
    </ol>
    <p class="pide-nota">Con los dos saldos, el puente muestra cómo cada uno llega al saldo conciliado y cuánto queda sin explicar.</p>
  </div>`;
  $$('[data-ir]', $('#puenteLienzo')).forEach(b => b.onclick = () => {
    const campo = $(`#saldo-${b.dataset.ir}`);
    campo.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center'});
    campo.focus({preventScroll: true});
  });
}

const SVG = 'http://www.w3.org/2000/svg';

function pasosDelPuente() {
  // Cada paso tiene el nivel en su borde izquierdo y en el derecho: el banco avanza de izquierda a derecha y libros al revés
  const e = resultado.estado;
  const ajustes = (inicio, lista) => {
    let nivel = inicio;
    return lista.filter(a => a.v !== 0).map(a => { const antes = nivel; nivel += a.v; return {tipo: 'ajuste', t: a.t, v: a.v, antes, despues: nivel}; });
  };
  const banco = ajustes(e.banco.saldo, [
    {t: ['Depósitos', 'en tránsito'], v: e.banco.depositosEnTransito},
    {t: ['Cheques', 'no cobrados'], v: e.banco.chequesNoCobrados}
  ]).map(p => ({...p, izq: p.antes, der: p.despues}));
  const libro = ajustes(e.libro.saldo, [
    {t: ['Créditos sin', 'registrar'], v: e.libro.creditosSinRegistrar},
    {t: ['Débitos sin', 'registrar'], v: e.libro.debitosSinRegistrar}
  ]).map(p => ({...p, izq: p.despues, der: p.antes})).reverse();
  return [
    {tipo: 'saldo', t: ['Saldo según', 'el banco'], izq: null, der: e.banco.saldo, valor: e.banco.saldo},
    ...banco,
    {tipo: 'centro', t: ['Saldo', 'conciliado'], izq: e.banco.ajustado, der: e.libro.ajustado, banco: e.banco.ajustado, libro: e.libro.ajustado},
    ...libro,
    {tipo: 'saldo', t: ['Saldo según', 'libros'], izq: e.libro.saldo, der: null, valor: e.libro.saldo}
  ];
}

function escala(pasos) {
  const niveles = pasos.flatMap(p => [p.izq, p.der]).filter(v => v !== null);
  let lo = Math.min(...niveles), hi = Math.max(...niveles), base = Math.min(0, lo), corte = false;
  const tramo = hi - lo;
  // Si los ajustes son chicos frente a los saldos, el eje no empieza en cero (y se marca el corte)
  if (lo > 0 && tramo > 0 && tramo < lo * 0.6) { base = Math.max(0, lo - tramo * 0.9); corte = base > 0; }
  if (hi === base) hi = base + 1;
  return {base, hi, corte};
}

function el(nombre, attrs = {}, texto) {
  const n = document.createElementNS(SVG, nombre);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (texto !== undefined) n.textContent = texto;
  return n;
}

function dibujarPuente() {
  const lienzo = $('#puenteLienzo');
  const ancho = Math.round(lienzo.clientWidth);
  if (!ancho) return;
  const pasos = pasosDelPuente(), {base, hi, corte} = escala(pasos);
  const dif = resultado.estado.diferencia;
  lienzo.innerHTML = '';
  const vertical = ancho >= 520;
  // En el celular, con diferencia, el puente arranca resumido: los saldos, lo conciliado y lo que falta; los ajustes se despliegan
  const ajustes = pasos.filter(p => p.tipo === 'ajuste').length;
  const plegable = !vertical && dif !== 0 && ajustes > 0, compacto = plegable && !puenteAbierto;
  const svg = vertical ? puenteVertical(pasos, ancho, base, hi, corte, dif) : puenteHorizontal(compacto ? pasos.filter(p => p.tipo !== 'ajuste') : pasos, ancho, base, hi, corte, dif, compacto);
  svg.setAttribute('role', 'img');
  const e = resultado.estado;
  svg.setAttribute('aria-label', `Saldo del banco ${dinero(e.banco.saldo)}, conciliado ${dinero(e.banco.ajustado)}. Saldo de libros ${dinero(e.libro.saldo)}, conciliado ${dinero(e.libro.ajustado)}.` +
    (dif ? ` Diferencia sin explicar ${dinero(Math.abs(dif))}.` : ''));
  lienzo.append(svg);
  // Si la diferencia ocupa pocos píxeles en el puente, se dibuja aparte con su propia escala
  const pixeles = Math.abs(dif) / (hi - base) * (vertical ? ALTO_PLANO : ancho);
  if (dif && pixeles < 16 && !compacto) lienzo.append(lupa(ancho));
  const alternar = $('#puenteAlternar');
  alternar.hidden = !plegable;
  alternar.setAttribute('aria-expanded', String(!compacto));
  alternar.textContent = compacto ? `Ver los ${plural(ajustes, 'ajuste', 'ajustes')} paso a paso` : 'Ver solo los saldos';
  $('#puente figcaption').textContent = 'De cada saldo al saldo conciliado' + (corte ? '. El eje no empieza en cero.' : '');
}

const ALTO_PLANO = 220;

function puenteVertical(pasos, W, base, hi, corte, dif) {
  const arriba = 40, abajo = 50, altoPlano = ALTO_PLANO, H = arriba + altoPlano + abajo;
  const svg = el('svg', {width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'puente-svg'});
  const y = v => arriba + altoPlano - (v - base) / (hi - base) * altoPlano;
  const piso = arriba + altoPlano;
  const col = W / pasos.length, barra = Math.min(64, col * 0.6);
  const cx = i => col * i + col / 2;
  const marcaCorte = x => svg.append(el('path', {d: `M${x - barra / 2 - 2} ${piso - 12} l${barra + 4} -7 v6 l${-barra - 4} 7z`, class: 'corte'}));

  // Conectores: el nivel del borde derecho de cada paso es el del borde izquierdo del siguiente
  pasos.slice(0, -1).forEach((p, i) => {
    const yy = Math.round(y(p.der)) + .5;
    svg.append(el('line', {x1: cx(i) - barra / 2, x2: cx(i + 1) + barra / 2, y1: yy, y2: yy, class: 'conector'}));
  });
  pasos.forEach((p, i) => {
    const x = cx(i);
    const etiqueta = (texto, yy, clase) => svg.append(el('text', {x, y: yy, class: clase, 'text-anchor': 'middle'}, texto));
    if (p.tipo === 'saldo') {
      svg.append(el('rect', {x: x - barra / 2, y: y(p.valor), width: barra, height: piso - y(p.valor), class: 'b-saldo'}));
      if (corte) marcaCorte(x);
      etiqueta(dinero(p.valor), y(p.valor) - 9, 'valor fuerte');
    } else if (p.tipo === 'ajuste') {
      const top = Math.min(y(p.izq), y(p.der));
      svg.append(el('rect', {x: x - barra / 2, y: top, width: barra, height: Math.max(2, Math.abs(y(p.izq) - y(p.der))), class: 'b-ajuste'}));
      etiqueta(conSigno(p.v), top - 9, 'valor');
    } else {
      const doble = p.banco !== p.libro, w = doble ? barra / 2 - 1 : barra;
      (doble ? [[x - w - 1, p.banco], [x + 1, p.libro]] : [[x - w / 2, p.banco]]).forEach(([xx, v]) =>
        svg.append(el('rect', {x: xx, y: y(v), width: w, height: piso - y(v), class: 'b-centro'})));
      if (corte) marcaCorte(x);
      if (doble) {
        const y1 = y(Math.max(p.banco, p.libro)), y2 = y(Math.min(p.banco, p.libro));
        svg.append(el('rect', {x: x - barra / 2 - 8, y: y1 - (y2 - y1 < 5 ? 2 : 0), width: barra + 16, height: Math.max(5, y2 - y1), class: 'b-brecha'}));
        etiqueta(dinero(Math.abs(dif)), y1 - 25, 'valor brecha');
        etiqueta('sin explicar', y1 - 9, 'nota-brecha');
      } else etiqueta(dinero(p.banco), y(p.banco) - 9, 'valor fuerte');
    }
    p.t.forEach((linea, k) => etiqueta(linea, piso + 21 + k * 17, p.tipo === 'centro' ? 'rotulo fuerte' : 'rotulo'));
  });
  svg.append(el('line', {x1: 0, x2: W, y1: piso + .5, y2: piso + .5, class: 'eje'}));
  return svg;
}

function puenteHorizontal(pasos, W, base, hi, corte, dif, compacto = false) {
  // En pantallas angostas el mismo puente se gira: cada paso es una fila
  const filas = pasos.flatMap(p => p.tipo !== 'centro' ? [p]
    : p.banco === p.libro ? [{...p, valor: p.banco}]
    : [{...p, t: ['Conciliado según el banco'], valor: p.banco, der: p.banco},
       {tipo: 'brecha', t: ['Sin explicar'], izq: p.banco, der: null},
       {...p, t: ['Conciliado según libros'], valor: p.libro, izq: p.libro}]);
  const altoFila = 36, H = filas.length * altoFila;
  const svg = el('svg', {width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'puente-svg'});
  const x = v => Math.max(0, Math.min(W, (v - base) / (hi - base) * W));
  filas.forEach((f, i) => {
    const top = i * altoFila, yb = top + 19, hb = 10;
    let a, b, clase, valor;
    if (f.tipo === 'saldo' || f.tipo === 'centro') { a = base; b = f.valor; clase = f.tipo === 'saldo' ? 'b-saldo' : 'b-centro'; valor = dinero(f.valor); }
    else if (f.tipo === 'ajuste') { a = f.izq; b = f.der; clase = 'b-ajuste'; valor = conSigno(f.v); }
    else { const c = filas[i - 1].valor, d = filas[i + 1].valor; a = c; b = d; clase = 'b-brecha'; valor = dinero(Math.abs(dif)); }
    const tono = f.tipo === 'brecha' ? ' brecha' : f.tipo === 'ajuste' ? '' : ' fuerte';
    svg.append(el('text', {x: 0, y: top + 13, class: 'rotulo' + tono}, f.t.join(' ')));
    svg.append(el('text', {x: W, y: top + 13, 'text-anchor': 'end', class: 'valor' + tono}, valor));
    const xa = Math.min(x(a), x(b));
    svg.append(el('rect', {x: xa - (f.tipo === 'brecha' ? 2 : 0), y: yb, width: Math.max(f.tipo === 'brecha' ? 5 : 2, Math.abs(x(b) - x(a))), height: hb, class: clase}));
    if (corte && (f.tipo === 'saldo' || f.tipo === 'centro')) svg.append(el('path', {d: `M14 ${yb - 2} h5 l-4 ${hb + 4} h-5z`, class: 'corte'}));
    const sig = filas[i + 1];
    if (sig && !compacto && f.tipo !== 'brecha' && sig.tipo !== 'brecha') {
      const v = f.der ?? sig.izq;
      const xx = Math.round(x(v)) + .5;
      // La guía salta la línea de texto de la fila siguiente para no tapar las cifras
      [[yb + hb, top + altoFila + 1], [top + altoFila + 16, yb + altoFila]].forEach(([y1, y2]) =>
        svg.append(el('line', {x1: xx, x2: xx, y1, y2, class: 'conector'})));
    }
  });
  return svg;
}

function lupa(W) {
  // Una regla con cota, como en un plano: los dos saldos conciliados y, entre ellos, lo que falta explicar
  const e = resultado.estado;
  const [bajo, alto] = [{t: 'Libros', v: e.libro.ajustado}, {t: 'Banco', v: e.banco.ajustado}].sort((a, b) => a.v - b.v);
  const H = 100, eje = 56, x0 = Math.round(W * .34), x1 = Math.round(W * .66);
  const svg = el('svg', {width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'puente-svg lupa', 'aria-hidden': 'true'});
  svg.append(el('text', {x: 0, y: 13, class: 'rotulo'}, 'La diferencia, ampliada'));
  svg.append(el('line', {x1: 0, x2: W, y1: eje + .5, y2: eje + .5, class: 'conector'}));
  svg.append(el('rect', {x: x0, y: eje - 10, width: x1 - x0, height: 10, class: 'b-brecha'}));
  [[x0, bajo, 'end', -7], [x1, alto, 'start', 7]].forEach(([x, lado, ancla, d]) => {
    svg.append(el('line', {x1: x + .5, x2: x + .5, y1: eje - 16, y2: eje + 40, class: 'tic'}));
    svg.append(el('text', {x: x + d, y: eje + 20, 'text-anchor': ancla, class: 'rotulo'}, `Conciliado, ${lado.t.toLowerCase()}`));
    svg.append(el('text', {x: x + d, y: eje + 37, 'text-anchor': ancla, class: 'valor fuerte'}, dinero(lado.v)));
  });
  svg.append(el('text', {x: (x0 + x1) / 2, y: eje - 20, 'text-anchor': 'middle', class: 'valor brecha'}, `${dinero(alto.v - bajo.v)} sin explicar`));
  return svg;
}

$('#puenteAlternar').onclick = () => { puenteAbierto = !puenteAbierto; dibujarPuente(); };

new ResizeObserver(() => { if (resultado && !resultado.sinSaldos && !$('#resultado').hidden) dibujarPuente(); }).observe($('#puenteLienzo'));

// ---------------------------------------------------------------- detalle

const TIPOS = {referencia: 'Por referencia', monto: 'Por monto y fecha', agrupado: 'Agrupado'};
const PUNTEO = '<svg class="punteo" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3.2 3.2L12 3.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

function pintarDetalle() {
  $$('.pestanas [role=tab]').forEach(b => {
    const activa = b.dataset.p === pestana;
    b.setAttribute('aria-selected', String(activa));
    b.tabIndex = activa ? 0 : -1;
    if (activa) $('#detalle').setAttribute('aria-labelledby', b.id);
  });
  const pendientes = (lista, ayuda) => {
    if (!lista.length) return `<p class="ayuda">${ayuda}</p><p class="vacio">No hay nada pendiente de este lado.</p>`;
    const total = lista.reduce((s, m) => s + m.monto, 0);
    return `<p class="ayuda">${ayuda}</p><div class="tabla-envoltura"><table class="tabla pendientes">
      <thead><tr><th class="c-fecha">Fecha</th><th class="c-ref">Ref.</th><th>Descripción</th><th class="c-motivo">Qué es</th><th class="num">Monto</th></tr></thead>
      <tbody>${lista.map(m => `<tr>
        <td class="c-fecha">${fechaCorta(m.fecha)}</td><td class="c-ref">${esc(m.referencia)}</td>
        <td class="c-desc">${texto(m.descripcion)}</td><td class="c-motivo">${esc(m.motivo.texto)}</td>
        <td class="num">${monto(m.monto)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4">Total, ${plural(lista.length, 'partida', 'partidas')}</td><td class="num">${monto(total)}</td></tr></tfoot>
    </table></div>`;
  };
  if (pestana === 'banco') $('#detalle').innerHTML = pendientes(resultado.pendientesBanco, 'Están en el extracto y no en libros. Normalmente hay que registrarlos en la contabilidad.');
  else if (pestana === 'libro') $('#detalle').innerHTML = pendientes(resultado.pendientesLibro, 'Están en libros y el banco todavía no los refleja. Se esperan en el próximo extracto.');
  else {
    const movs = lista => lista.map(m => `<span class="mov"><span class="c-fecha">${fechaCorta(m.fecha).slice(0, 5)}</span> ${texto(m.descripcion)}${lista.length > 1 ? ` <span class="parcial">${monto(m.monto)}</span>` : ''}</span>`).join('');
    $('#detalle').innerHTML = !resultado.pares.length ? '<p class="vacio">Ningún movimiento se pudo cruzar. Revisa las columnas y la tolerancia de fechas.</p>'
      : `<p class="ayuda">${plural(resultado.pares.length, 'cruce reúne', 'cruces reúnen')} ${plural(resultado.resumen.conciliadosBanco, 'movimiento', 'movimientos')} del extracto con ${resultado.resumen.conciliadosLibro} del mayor. Cada línea es un cruce; los agrupados juntan varios movimientos de un lado.</p>
      <div class="tabla-envoltura"><table class="tabla pares">
      <thead><tr><th class="c-cruce">Cruce</th><th>En el banco</th><th>En libros</th><th class="num">Monto</th></tr></thead>
      <tbody>${resultado.pares.map(p => `<tr>
        <td class="c-cruce"><div class="cruce">${PUNTEO}<span>${TIPOS[p.tipo]}<small>${p.dias ? plural(p.dias, 'día', 'días') + ' de diferencia' : 'mismo día'}</small></span></div></td>
        <td class="c-banco" data-lado="Banco">${movs(p.banco)}</td>
        <td class="c-libro" data-lado="Libros">${movs(p.libro)}</td>
        <td class="num">${monto(p.monto)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }
}
const pestanas = $$('.pestanas [role=tab]');
pestanas.forEach((b, i) => {
  b.onclick = () => { pestana = b.dataset.p; pintarDetalle(); };
  b.onkeydown = e => {
    const destino = {ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: pestanas.length - 1}[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    const sig = pestanas[(destino + pestanas.length) % pestanas.length];
    pestana = sig.dataset.p; pintarDetalle(); sig.focus();
  };
});

$('#exportar').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + aCsv(resultado)], {type: 'text/csv;charset=utf-8'}));
  a.download = 'conciliacion.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#imprimir').onclick = () => print();
