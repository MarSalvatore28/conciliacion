# Conciliación bancaria

[![Pruebas](https://github.com/MarSalvatore28/conciliacion/actions/workflows/ci.yml/badge.svg)](https://github.com/MarSalvatore28/conciliacion/actions/workflows/ci.yml)

Cruza el **extracto del banco** con el **mayor de la cuenta Bancos**, encuentra lo que falta registrar de cada lado y arma el **estado de conciliación**. Funciona en el navegador: los archivos no se suben a ningún servidor.

**Demo:** https://conciliacion.pages.dev · pulsa «Usar el ejemplo» para verlo con una ferretería ficticia.

![Estado de conciliación](docs/capturas/estado.jpg)

## Qué hace

1. **Lee los dos archivos como vienen**: CSV con coma, punto y coma o tabulador, Excel (.xlsx), líneas de título antes de la tabla, montos como `1.234,56`, `1,234.56`, `(12.50)` o `12.50-` y fechas `dd/mm/aaaa`. Reconoce solo las columnas (fecha, descripción, referencia, débito y crédito, debe y haber, saldo) y deja corregirlas.
2. **Empareja los movimientos** en tres pasadas:
   - **por referencia**: el mismo número de cheque o transferencia en los dos lados, aunque las fechas estén lejos;
   - **por monto y fecha**: dentro de la tolerancia de días, primero los más cercanos y con descripción más parecida, así dos nóminas iguales no se cruzan entre sí;
   - **agrupados**: un depósito del banco que en libros son varios cobros, o una transferencia que el banco partió en dos.
3. **Explica cada pendiente**: comisiones, IVA de comisiones e impuestos debitados, intereses, cobros que no se registraron, cheques girados y no cobrados, depósitos en tránsito.
4. **Arma el estado de conciliación** con los saldos finales y dice si cuadra al centavo. Si no cuadra, muestra la diferencia que los pendientes no explican. Un gráfico de puente lleva cada saldo, ajuste por ajuste, hasta el saldo conciliado.
5. **Avisa de posibles errores de digitación**: montos con dos cifras invertidas (456,30 contra 465,30) o con un cero de más.
6. Exporta el resultado a CSV para Excel e imprime el estado en una hoja, con espacio para las firmas de quien elabora y quien revisa.

<p>
  <img src="docs/capturas/archivos.jpg" width="66%" alt="Archivos cargados y columnas reconocidas">
  <img src="docs/capturas/celular.jpg" width="30%" alt="Vista en el celular">
</p>

## Cómo está hecho

| Parte | Tecnología |
|---|---|
| Motor | [`public/motor.js`](public/motor.js): JavaScript sin dependencias, el mismo archivo en el navegador y en Node |
| Interfaz | HTML, CSS y JavaScript sin frameworks ni compilación; tipografías Archivo y Source Serif 4 (OFL) servidas desde `public/fonts/` |
| Excel | SheetJS, que se descarga solo cuando subes un .xlsx |
| Pruebas | `node:test`, en GitHub Actions con Node 20 y 22 |
| Publicación | Cloudflare Pages, como sitio estático |

Algunas decisiones:

- **Centavos enteros.** Todos los montos se convierten a centavos al leerlos, así las sumas no arrastran errores de punto flotante y «cuadra al centavo» es literal.
- **Cada documento con su signo.** En el extracto el crédito es positivo; en el mayor, el debe. Un depósito queda positivo en los dos lados y un cheque negativo en los dos, sin invertir nada.
- **Búsqueda acotada.** Para los agrupados se prueban combinaciones de hasta 3 movimientos entre los 18 más cercanos en fecha: menos de mil combinaciones por movimiento, instantáneo aun con meses largos.
- **Sin servidor.** Un extracto bancario es información delicada. Como todo se calcula en el navegador, no hay nada que proteger del otro lado.

## Usar el motor en tu código

```js
import {leerCsv, detectarColumnas, aMovimientos, conciliar, estadoDeConciliacion} from './motor.js';

const leer = (texto, prefijo) => {
  const {columnas, filas} = leerCsv(texto);
  return aMovimientos(filas, detectarColumnas(columnas), prefijo).movimientos;
};

const resultado = conciliar(leer(extracto, 'b'), leer(mayor, 'l'), {dias: 3});
const estado = estadoDeConciliacion(resultado, {saldoBanco: 459999, saldoLibro: 361732});  // en centavos
estado.diferencia;  // 0 si cuadra
```

## Correrlo en tu máquina

```bash
npm test                                   # 14 pruebas, incluido el ejemplo completo
python -m http.server 8080 -d public       # o cualquier servidor estático; abre http://localhost:8080
```

Los archivos de ejemplo se generan con `npm run ejemplo`. Los datos son inventados.

## Licencia

© 2026 Marlo Valle. Todos los derechos reservados. Si quieres usarlo en tu estudio contable o tu empresa, escríbeme.
