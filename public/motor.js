// Conciliación bancaria · motor sin dependencias. Corre igual en el navegador y en Node.
//
// Convención de signos (la de cada documento, sin invertir nada):
//   extracto del banco: crédito (entra plata) positivo, débito (sale) negativo
//   mayor de la cuenta Bancos: debe (aumenta) positivo, haber (disminuye) negativo
// Así un depósito es positivo en los dos lados y un cheque es negativo en los dos.
// Los montos se manejan en centavos enteros para que 0,1 + 0,2 sea exactamente 0,30.

// ---------------------------------------------------------------- lectura de CSV

/** Lee un CSV con separador , ; o tabulador (lo detecta), comillas y BOM. */
export function leerCsv(texto) {
  texto = String(texto).replace(/^﻿/, '');
  // El separador es el que más se repite en alguna de las primeras líneas (las de título no tienen ninguno)
  const primeras = texto.split(/\r?\n/).filter(l => l.trim()).slice(0, 15);
  const sep = [';', '\t', ','].map(s => [s, Math.max(0, ...primeras.map(l => contarFuera(l, s)))]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some(v => v.trim())) filas.push(fila.map(v => v.trim()));
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some(v => v.trim())) filas.push(fila.map(v => v.trim()));
  // Los extractos suelen traer líneas de título antes de la tabla: la cabecera es la primera fila con 3 o más celdas llenas
  const inicio = Math.max(0, filas.findIndex(f => f.filter(Boolean).length >= 3));
  const [columnas = [], ...resto] = filas.slice(inicio);
  return {separador: sep, columnas, filas: resto};
}

function contarFuera(linea, sep) {
  let n = 0, dentro = false;
  for (const c of linea) { if (c === '"') dentro = !dentro; else if (c === sep && !dentro) n++; }
  return n;
}

// ---------------------------------------------------------------- números y fechas

/** «1.234,56», «1,234.56», «-12,5», «(12.50)», «$ 1.234,56», «12.50-» → centavos (entero). null si no es número. */
export function aCentavos(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? Math.round(valor * 100) : null;
  let s = String(valor ?? '').trim();
  if (!s) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(s)) { negativo = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { negativo = true; s = s.slice(0, -1); }
  s = s.replace(/[^\d.,-]/g, '');
  if (s.startsWith('-')) { negativo = !negativo; s = s.slice(1); }
  if (!/\d/.test(s) || s.includes('-')) return null;
  const ultPunto = s.lastIndexOf('.'), ultComa = s.lastIndexOf(',');
  let decimal = null;
  if (ultPunto >= 0 && ultComa >= 0) decimal = ultPunto > ultComa ? '.' : ',';
  else if (ultPunto >= 0 || ultComa >= 0) {
    // Un solo tipo de separador: si se repite o lleva 3 dígitos detrás, es de miles («1.234», «1,234,567»)
    const sepUnico = ultPunto >= 0 ? '.' : ',';
    const veces = s.split(sepUnico).length - 1;
    const detras = s.length - s.lastIndexOf(sepUnico) - 1;
    decimal = veces === 1 && detras !== 3 ? sepUnico : null;
  }
  let entero = s, dec = '';
  if (decimal) { const k = s.lastIndexOf(decimal); entero = s.slice(0, k); dec = s.slice(k + 1); }
  entero = entero.replace(/[.,]/g, '');
  const centavos = Number(entero || '0') * 100 + Number((dec + '00').slice(0, 2));
  return negativo ? -centavos : centavos;
}

export const aDolares = c => (c / 100).toFixed(2);

/** dd/mm/aaaa, dd-mm-aaaa, dd/mm/aa, aaaa-mm-dd, dd.mm.aaaa → 'aaaa-mm-dd'. null si no es fecha válida. */
export function aFecha(valor) {
  const s = String(valor ?? '').trim();
  let a, m, d;
  let r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (r) [, a, m, d] = r;
  else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    [, d, m, a] = r;
    if (a.length === 2) a = '20' + a;
  } else return null;
  const iso = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const f = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(f.getTime()) && f.toISOString().slice(0, 10) === iso ? iso : null;
}

const DIA = 86400000;
export const diasEntre = (a, b) => Math.round(Math.abs(new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / DIA);

// ---------------------------------------------------------------- columnas

const PISTAS = {
  fecha: /^fecha|fec\.?$|date/i,
  descripcion: /descrip|concepto|detalle|glosa|transacc|movimiento|beneficiario/i,
  referencia: /refer|documento|n[uú]m|^doc|comprobante|cheque|^ref/i,
  monto: /^monto|^valor|^importe|amount/i,
  debito: /d[eé]bito|cargo|retiro|egreso|^haber|salida/i,
  credito: /cr[eé]dito|abono|dep[oó]sito|ingreso|^debe|entrada/i,
  saldo: /saldo|balance/i
};

/**
 * Adivina qué columna es cada cosa. Para el mayor contable, debe aumenta Bancos (columna «credito» del
 * mapeo, positiva) y haber la disminuye (columna «debito», negativa): el nombre interno es por el signo.
 */
export function detectarColumnas(columnas) {
  const mapeo = {};
  const usadas = new Set();
  for (const campo of ['saldo', 'fecha', 'debito', 'credito', 'monto', 'referencia', 'descripcion']) {
    const i = columnas.findIndex((c, k) => !usadas.has(k) && PISTAS[campo].test(c));
    if (i >= 0) { mapeo[campo] = i; usadas.add(i); }
  }
  if (mapeo.debito !== undefined && mapeo.credito !== undefined) delete mapeo.monto;
  return mapeo;
}

/** Convierte las filas en movimientos con el mapeo de columnas. Las filas sin fecha o sin monto se descartan y se cuentan. */
export function aMovimientos(filas, mapeo, prefijo = 'm') {
  const movimientos = [], descartadas = [];
  filas.forEach((f, i) => {
    const fecha = aFecha(f[mapeo.fecha]);
    let monto = null;
    if (mapeo.monto !== undefined) monto = aCentavos(f[mapeo.monto]);
    else {
      const cr = aCentavos(f[mapeo.credito]) || 0, db = aCentavos(f[mapeo.debito]) || 0;
      if (cr || db) monto = Math.abs(cr) - Math.abs(db);
    }
    if (!fecha || !monto) { descartadas.push(i + 1); return; }
    movimientos.push({
      id: `${prefijo}${i + 1}`, fila: i + 1, fecha, monto,
      descripcion: f[mapeo.descripcion] ?? '',
      referencia: mapeo.referencia !== undefined ? String(f[mapeo.referencia] ?? '') : ''
    });
  });
  return {movimientos, descartadas};
}

// ---------------------------------------------------------------- conciliación

const soloDigitos = r => String(r || '').replace(/\D/g, '').replace(/^0+/, '');
const palabras = t => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(p => p.length > 2));
function parecido(a, b) {
  const x = palabras(a), y = palabras(b);
  if (!x.size || !y.size) return 0;
  let comunes = 0;
  for (const p of x) if (y.has(p)) comunes++;
  return comunes / Math.min(x.size, y.size);
}
// La referencia puede venir sola o metida en la descripción («PAGO CHEQUE 001245»)
const referencias = m => new Set([soloDigitos(m.referencia), ...(String(m.descripcion).match(/\d{4,}/g) || []).map(soloDigitos)].filter(r => r.length >= 3));

/**
 * Cruza el extracto con el mayor.
 * opciones.dias: tolerancia de fechas (el banco y la contabilidad casi nunca registran el mismo día)
 * opciones.agrupar: cuántos movimientos como máximo se juntan para explicar uno (depósitos de varios cobros, comisiones partidas)
 */
export function conciliar(banco, libro, {dias = 3, agrupar = 3} = {}) {
  const libreB = new Map(banco.map(m => [m.id, m]));
  const libreL = new Map(libro.map(m => [m.id, m]));
  const pares = [];
  const emparejar = (bs, ls, tipo) => {
    bs.forEach(m => libreB.delete(m.id));
    ls.forEach(m => libreL.delete(m.id));
    const fechas = [...bs, ...ls].map(m => m.fecha).sort();
    pares.push({tipo, banco: bs, libro: ls, monto: bs.reduce((s, m) => s + m.monto, 0), dias: diasEntre(fechas[0], fechas.at(-1))});
  };

  // 1. Mismo monto y misma referencia (número de cheque, de transferencia, de documento), con más holgura de fechas
  for (const b of [...libreB.values()]) {
    const rb = referencias(b);
    if (!rb.size) continue;
    const l = [...libreL.values()]
      .filter(l => l.monto === b.monto && diasEntre(l.fecha, b.fecha) <= dias * 10 && [...referencias(l)].some(r => rb.has(r)))
      .sort((x, y) => diasEntre(x.fecha, b.fecha) - diasEntre(y.fecha, b.fecha))[0];
    if (l) emparejar([b], [l], 'referencia');
  }

  // 2. Mismo monto dentro de la tolerancia: primero los pares más cercanos en fecha y más parecidos en descripción
  const candidatos = [];
  for (const b of libreB.values()) for (const l of libreL.values()) {
    if (l.monto !== b.monto) continue;
    const d = diasEntre(l.fecha, b.fecha);
    if (d <= dias) candidatos.push({b, l, puntaje: d - parecido(b.descripcion, l.descripcion)});
  }
  candidatos.sort((x, y) => x.puntaje - y.puntaje);
  for (const {b, l} of candidatos) if (libreB.has(b.id) && libreL.has(l.id)) emparejar([b], [l], 'monto');

  // 3. Uno contra varios: un depósito del banco que en libros son varios cobros, o al revés
  if (agrupar > 1) {
    for (const b of [...libreB.values()]) {
      const grupo = buscarSuma(b, [...libreL.values()], dias, agrupar);
      if (grupo) emparejar([b], grupo, 'agrupado');
    }
    for (const l of [...libreL.values()]) {
      const grupo = buscarSuma(l, [...libreB.values()], dias, agrupar);
      if (grupo) emparejar(grupo, [l], 'agrupado');
    }
  }

  const pendientesBanco = [...libreB.values()].map(m => ({...m, motivo: motivoBanco(m)}));
  const pendientesLibro = [...libreL.values()].map(m => ({...m, motivo: motivoLibro(m)}));
  const suma = l => l.reduce((s, m) => s + m.monto, 0);
  return {
    pares, pendientesBanco, pendientesLibro,
    resumen: {
      movimientosBanco: banco.length, movimientosLibro: libro.length,
      conciliadosBanco: banco.length - pendientesBanco.length, conciliadosLibro: libro.length - pendientesLibro.length,
      sumaBanco: suma(banco), sumaLibro: suma(libro),
      pendienteBanco: suma(pendientesBanco), pendienteLibro: suma(pendientesLibro)
    }
  };
}

/** Busca entre 2 y `max` movimientos del mismo signo y cercanos en fecha que sumen exactamente el objetivo. */
function buscarSuma(objetivo, lista, dias, max) {
  const cerca = lista
    .filter(m => Math.sign(m.monto) === Math.sign(objetivo.monto) && Math.abs(m.monto) < Math.abs(objetivo.monto) && diasEntre(m.fecha, objetivo.fecha) <= dias)
    .sort((a, b) => diasEntre(a.fecha, objetivo.fecha) - diasEntre(b.fecha, objetivo.fecha))
    .slice(0, 18);  // con 18 candidatos y grupos de 3 son menos de 1.000 combinaciones
  const elegido = [];
  const probar = (desde, resta) => {
    if (resta === 0 && elegido.length >= 2) return true;
    if (elegido.length === max) return false;
    for (let i = desde; i < cerca.length; i++) {
      const m = cerca[i];
      if (Math.abs(m.monto) > Math.abs(resta)) continue;
      elegido.push(m);
      if (probar(i + 1, resta - m.monto)) return true;
      elegido.pop();
    }
    return false;
  };
  return probar(0, objetivo.monto) ? [...elegido] : null;
}

const quitarTildes = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Por qué un movimiento del banco no está en libros: casi siempre son cargos o abonos que la contabilidad aún no registra. */
export function motivoBanco(m) {
  const d = quitarTildes(m.descripcion);
  if (m.monto < 0) {
    if (/comision|costo|cargo|mantenimiento|chequera|tarjeta/.test(d)) return {codigo: 'nd_comision', texto: 'Comisión o cargo bancario sin registrar'};
    if (/\biva\b|impuesto|isd|retencion|sri|solca/.test(d)) return {codigo: 'nd_impuesto', texto: 'Impuesto debitado sin registrar'};
    if (/devuel|protest|rechaz/.test(d)) return {codigo: 'nd_devuelto', texto: 'Cheque devuelto o pago rechazado'};
    return {codigo: 'nd_otro', texto: 'Débito del banco sin registrar en libros'};
  }
  if (/interes|rendimiento/.test(d)) return {codigo: 'nc_interes', texto: 'Intereses ganados sin registrar'};
  if (/transfer|deposito|acredit|cobro/.test(d)) return {codigo: 'nc_cobro', texto: 'Cobro recibido sin registrar en libros'};
  return {codigo: 'nc_otro', texto: 'Crédito del banco sin registrar en libros'};
}

/** Por qué un movimiento de libros no está en el banco: lo típico son cheques no cobrados y depósitos en tránsito. */
export function motivoLibro(m) {
  const d = quitarTildes(m.descripcion);
  if (m.monto < 0) {
    if (/cheque|\bch\b|\bch\.?\s?\d/.test(d) || /cheque/i.test(m.referencia)) return {codigo: 'cheque_girado', texto: 'Cheque girado y no cobrado'};
    return {codigo: 'pago_transito', texto: 'Pago registrado que el banco aún no debita'};
  }
  return {codigo: 'deposito_transito', texto: 'Depósito en tránsito'};
}

/**
 * Estado de conciliación con los saldos finales de cada documento.
 *   saldo según banco + depósitos en tránsito − cheques y pagos no cobrados = saldo conciliado del banco
 *   saldo según libros + créditos del banco sin registrar − débitos del banco sin registrar = saldo conciliado de libros
 * Si los dos saldos conciliados no coinciden, la diferencia queda a la vista: algo está mal registrado.
 */
export function estadoDeConciliacion(resultado, {saldoBanco, saldoLibro}) {
  const suma = (l, f) => l.filter(f).reduce((s, m) => s + m.monto, 0);
  const transito = suma(resultado.pendientesLibro, m => m.monto > 0);
  const noCobrados = suma(resultado.pendientesLibro, m => m.monto < 0);
  const creditos = suma(resultado.pendientesBanco, m => m.monto > 0);
  const debitos = suma(resultado.pendientesBanco, m => m.monto < 0);
  const ajustadoBanco = saldoBanco + transito + noCobrados;
  const ajustadoLibro = saldoLibro + creditos + debitos;
  return {
    banco: {saldo: saldoBanco, depositosEnTransito: transito, chequesNoCobrados: noCobrados, ajustado: ajustadoBanco},
    libro: {saldo: saldoLibro, creditosSinRegistrar: creditos, debitosSinRegistrar: debitos, ajustado: ajustadoLibro},
    diferencia: ajustadoBanco - ajustadoLibro
  };
}

/** Resultado en CSV (separado por punto y coma, como lo abre Excel en Ecuador). */
export function aCsv(resultado) {
  const filas = [['estado', 'tipo', 'origen', 'fecha', 'referencia', 'descripcion', 'monto', 'grupo', 'motivo']];
  const dinero = c => aDolares(c).replace('.', ',');
  resultado.pares.forEach((p, i) => {
    for (const m of p.banco) filas.push(['conciliado', p.tipo, 'banco', m.fecha, m.referencia, m.descripcion, dinero(m.monto), i + 1, '']);
    for (const m of p.libro) filas.push(['conciliado', p.tipo, 'libros', m.fecha, m.referencia, m.descripcion, dinero(m.monto), i + 1, '']);
  });
  for (const m of resultado.pendientesBanco) filas.push(['pendiente', '', 'banco', m.fecha, m.referencia, m.descripcion, dinero(m.monto), '', m.motivo.texto]);
  for (const m of resultado.pendientesLibro) filas.push(['pendiente', '', 'libros', m.fecha, m.referencia, m.descripcion, dinero(m.monto), '', m.motivo.texto]);
  return filas.map(f => f.map(v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';')).join('\r\n');
}

/**
 * Pistas para lo que quedó pendiente en los dos lados con montos casi iguales: el error de digitación
 * más común es invertir dos cifras (la diferencia es múltiplo de 9) o poner un cero de más o de menos.
 */
export function sugerencias(resultado, {dias = 5} = {}) {
  const lista = [];
  const cifras = c => String(Math.abs(c)).split('').sort().join('');
  const usados = new Set();
  for (const b of resultado.pendientesBanco) for (const l of resultado.pendientesLibro) {
    if (usados.has(b.id) || usados.has(l.id) || Math.sign(b.monto) !== Math.sign(l.monto) || diasEntre(b.fecha, l.fecha) > dias) continue;
    const x = Math.abs(b.monto), y = Math.abs(l.monto);
    let tipo = null;
    if (x !== y && cifras(x) === cifras(y) && Math.abs(x - y) % 9 === 0) tipo = 'transposicion';
    else if (x === y * 10 || y === x * 10 || x === y * 100 || y === x * 100) tipo = 'cero';
    if (!tipo) continue;
    usados.add(b.id); usados.add(l.id);
    lista.push({tipo, banco: b, libro: l, diferencia: b.monto - l.monto,
      texto: tipo === 'transposicion' ? 'Parece que se invirtieron dos cifras al registrar' : 'Parece que sobra o falta un cero al registrar'});
  }
  return lista;
}
