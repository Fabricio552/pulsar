# Pulsar

Aplicación web progresiva (**PWA**) y **100% local-first** diseñada para diagnosticar y mejorar tu salud financiera real (*Tu salud financiera, en ritmo*). Sin backend, sin cuentas obligatorias y sin compilación: funciona con HTML, CSS y módulos ES nativos.

## Qué incluye

### Núcleo financiero
- **Score de Salud Financiera (0–100)** con 5 sub-indicadores: tasa de ahorro, cobertura del fondo de emergencia, equilibrio **50 / 30 / 20**, carga de deudas (DTI) y control de fugas/hábitos.
- **Radar de Gastos Hormiga y Suscripciones**: detecta compras pequeñas recurrentes (con impacto anual y costo de oportunidad a 5 años) y servicios repetidos entre meses.
- **Importador CSV inteligente**: soporta coma, punto y coma y tabulación, formato **Excel en español** (UTF-8 BOM, `;`, coma decimal `1.250,50` y directiva `sep=;`), fechas `DD/MM/YYYY`, auto-categorización y detección de duplicados. Incluye extracto ficticio en `assets/ejemplo-extracto.csv`.
- **Metas de Ahorro y Fondo de Emergencia** dinámico según tus gastos esenciales.
- **Multimoneda y apariencia**: 10 divisas (`USD`, `EUR`, `UYU`, `ARS`, `MXN`, `COP`, `CLP`, `BRL`, `PEN`, `GBP`) con tasas editables y tema claro, oscuro o automático.

### Fase 1 — Motor de decisiones y deudas avanzadas
- **Simulador "¿Me lo puedo permitir?"**: evalúa compras al contado o en cuotas con semáforo verde/amarillo/rojo, impacto en dinero libre y meses de atraso en tu salida de deudas.
- **Decisor "¿Dónde mando un extra?"**: compara priorizar el mini-colchón de 1 mes vs. **Avalancha** vs. **Bola de Nieve**.
- **Planificador de Deudas**: progreso real pagado, intereses quemados por mes, próximos vencimientos, **mapa de cuotas a 6 meses** y cálculo de **dinero libre real** sin doble conteo de mínimos ya pagados.

### Fase 2 — Ritmo diario, hábitos y Coach ampliado
- **Presupuesto diario "Libre hoy"**: divide tu margen libre real por los días que faltan hasta tu próximo cobro (`paydayDay`), descontando el gasto variable del día.
- **Pausa de 48 horas** (`#pausa`): cola anti-impulso con cálculo de intereses y días de deuda que ahorrás si redirigís el monto a una deuda o meta.
- **Check-in semanal** (`#checkin`): racha semanal, alertas tempranas de categorías arriba de ritmo (vs. promedio de 3 meses) y vencimientos en los próximos 7 días.
- **Cruce emocional × gasto** y **retos con impacto real** (`#habitos`): correlaciona tu ánimo con el gasto hormiga diario y permite transferir el ahorro liberado de los retos.
- **Pulsar Coach 100% local**: responde con tus números reales sobre *"Libre hoy"*, pausas 48h, resumen semanal, emociones, decisiones y deudas.

### Fase 3 — Categorías programables, gráficos interactivos y planificación
- **Categorías personalizadas programables**: creá categorías propias desde *Configuración* o en línea desde *Registrar movimiento* con nombre, tipo, cubo 50/30/20, color, evaluación hormiga y **palabras clave** que auto-clasifican movimientos nuevos e importaciones CSV.
- **Gráficos interactivos**: tooltips dinámicos por hover, foco de teclado y toque móvil en **Flujo 6 meses**, **Donut de categorías** (sincronizado con la leyenda y topes de presupuesto), **Barra 50/30/20** y **Curva de deudas** (exploración mes a mes con guía vertical).
- **Presupuestos mensuales por categoría**: topes con barras de avance, alertas al **80%** y **≥100%** integradas en *Movimientos*, *Pulso semanal* y el *Coach*.
- **Plantillas de movimientos recurrentes**: ingresos, gastos y ahorros fijos aplicables en 1 clic por mes sin duplicados.
- **Comparativa mes a mes y recordatorio de respaldo**: deltas frente al mes previo en *Salud Financiera* y aviso configurable para exportar copia JSON local.
- **Tarjetas de crédito y compras en cuotas** (`#tarjetas`): creá tarjetas programables con cualquier límite y moneda, días de cierre y vencimiento, registrá compras en cuotas sin descontar caja hoy, seguí tu cupo usado/disponible, proyección a 6 meses y pagá el resumen mensual en un clic liberando cupo sin doble conteo.

---

## Privacidad y seguridad

- **100% local-first**: tus movimientos, metas, deudas, pausas y check-ins se guardan únicamente en el navegador de tu dispositivo (`IndexedDB` + caché offline vía Service Worker). No se envían datos a servidores externos ni hay telemetría.
- **Datos de ejemplo ficticios**: tanto el perfil demo como `assets/ejemplo-extracto.csv` contienen datos simulados.
- **Higiene del repositorio**: `.gitignore` bloquea archivos `.env`, llaves (`.pem`/`.key`), respaldos exportados (`pulsar-respaldo*.json`, `pulsar-movimientos*.csv`, `*backup*.json`), artefactos de diseño (`*.zip`, `logos.html`, `assets/logos/`) y temporales de Python/SO.

---

## Publicación en GitHub Pages e instalación en celular

Esta app es estática pura (incluye `.nojekyll` para evitar procesamiento Jekyll):

1. En el repositorio de GitHub, ir a **Settings → Pages**.
2. En **Source**, elegir **Deploy from a branch** → rama **`main`**, carpeta **`/ (root)`**, y guardar.
3. Quedará publicada en `https://Fabricio552.github.io/pulsar/`.

### Instalar como app (PWA)
- **Android (Chrome / Edge):** abrí el link `https://...`, tocá **"Instalar app"** (o menú `⋮` → **"Instalar aplicación"**).
- **iPhone / iPad (Safari):** abrí el link en **Safari**, tocá **Compartir** y elegí **"Agregar a inicio"**.

---

## Ejecución local y tests

No requiere Node.js ni paso de build; incluye un servidor HTTP estático en Python 3:

```powershell
python server.py --port 8080
```

- App local: `http://127.0.0.1:8080/`
- Suite de tests unitarios (30 pruebas): `http://127.0.0.1:8080/tests.html`

Para probarla desde el celular en la misma red Wi-Fi:

```powershell
python server.py --host 0.0.0.0 --port 8080
```

Luego abrí `http://<IP-LOCAL-DE-TU-PC>:8080/` en tu celular.
