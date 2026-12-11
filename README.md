# Organigrama interactivo

Organigrama de la empresa en forma de mapa: con zoom, búsqueda, login y base de datos.

- **Mapa**: las áreas aparecen como bloques de color. Se navega arrastrando y con la rueda del mouse. Al alejar la vista solo se ven los nombres en grande.
- **Área**: al hacer clic se amplía con una animación y muestra a las personas con su cargo, el jefe arriba y las subáreas.
- **Persona**: al hacer clic se abre su tarjeta con teléfono, anexo y correo (con botón para copiar), a quién reporta y quiénes tiene a su cargo.
- **Buscador** (`Ctrl + K`): busca por nombre, cargo, correo o área.
- **Administrador**: arma el organigrama con «Agregar → Área nueva / Persona», indicando dónde va cada cosa y el color de cada área. También gestiona los usuarios (lector o administrador).
- **Excel**: importa muchas personas de una vez desde una plantilla, con vista previa antes de guardar. También exporta el organigrama actual.
- **Fondo**: puntitos animados. La cámara se desplaza un poco al mover el mouse.
- **Modo claro / oscuro**: en **Administrar → Ajustes → Apariencia** (Claro, Oscuro o Sistema), o con el botón de luna/sol de la barra superior, disponible para todos los usuarios. Cada navegador recuerda su elección.

## Tecnología

| Parte | Herramienta |
|---|---|
| Frontend | React 19 + TypeScript + Vite, con animaciones de Framer Motion |
| Backend | Node.js 24 + Express 5 (TypeScript) |
| Base de datos | SQLite, integrado en Node (archivo `data/organigrama.db`) |
| Seguridad | Contraseñas cifradas con scrypt, sesión en cookie HttpOnly y límite de intentos de login |

## Requisitos

- Node.js 24 o superior

## Uso en desarrollo

```powershell
npm install
npm run dev
```

Luego abre http://localhost:5173

La primera vez que arranca se crea el usuario **admin**. Su contraseña se genera al azar y se guarda en `data/admin-inicial.txt`. Después de ingresar, cámbiala en **Administrar → Ajustes** y borra ese archivo.

### Datos de ejemplo

```powershell
npm run seed:demo -- --force
```

Este comando borra todas las áreas y personas y carga una empresa de ejemplo, marcada como «datos de ejemplo».

Para limpiar el organigrama, ve a **Administrar → Ajustes → Limpiar organigrama**:

- **Quitar datos de ejemplo**: elimina solo lo que cargó el comando anterior. Lo que hayas agregado tú se conserva, incluidas las áreas de ejemplo donde registraste a alguien.
- **Vaciar todo**: elimina todas las áreas y personas. Los usuarios y ajustes se mantienen.

## Importar desde Excel

En **Administrar → Excel**:

1. **Descargar plantilla**. Cada fila es una persona, con estas columnas: Área, Área superior, Nombre, Cargo, Es jefe (Sí/No), Teléfono, Anexo, Correo, Reporta a y Color del área. Solo «Área» es obligatoria.
2. Llénala. El programa también reconoce otros nombres de columna habituales («Puesto», «Celular», «E-mail», «Depende de», «Jefe directo»…) y salta las filas de título que haya sobre los encabezados.
3. Elige el modo:
   - **Agregar / actualizar**: conserva lo actual. Reconoce a cada persona por su correo, o por nombre + área. Las celdas vacías no borran datos ya registrados.
   - **Reemplazar todo**: borra las áreas y personas actuales y deja solo lo del archivo. Los usuarios no se tocan.
4. Sube el archivo y revisa la **vista previa**: muestra cuántas áreas y personas se crearán o actualizarán, los errores (indicando la fila) y los avisos. No se guarda nada hasta pulsar **Importar**.

**Exportar organigrama actual** genera un Excel con el mismo formato. Sirve como respaldo, o para editar en Excel y volver a importar.

Notas: los nombres de área deben ser únicos, y en «Reporta a» conviene poner el correo del jefe, para evitar confusiones entre personas con el mismo nombre.

## Uso en producción (red de la empresa)

```powershell
npm run build
npm start
```

La aplicación queda disponible en `http://<IP-del-servidor>:3001` para todos los equipos de la red.

Variables opcionales:

- `API_PORT`: puerto, por defecto `3001`
- `DATA_DIR`: carpeta de la base de datos, por defecto `./data`
- `ADMIN_PASSWORD`: contraseña del admin inicial (solo se usa en el primer arranque)
- `TRUST_PROXY`: ponlo en `1` si la app está detrás de un proxy inverso (Nginx, IIS, Caddy), para que detecte bien la IP del cliente y el HTTPS

Si no defines `ADMIN_PASSWORD`, la contraseña inicial se genera sola y se guarda en `data/admin-inicial.txt` del servidor. Cámbiala al entrar por primera vez.

### Despliegue en un servidor desde el repositorio

Requiere **Node.js 24 o superior** (usa la base SQLite integrada de Node).

```bash
git clone <URL-del-repositorio> organigrama
cd organigrama
npm ci
npm run build
API_PORT=3001 ADMIN_PASSWORD='una-contraseña-segura' npm start
```

Para dejarlo corriendo como servicio en Linux puedes usar `pm2` (`pm2 start npm --name organigrama -- start`) o una unidad de systemd. Para actualizar: `git pull`, `npm ci`, `npm run build` y reiniciar el servicio. La carpeta `data/` no está en el repositorio, así que las actualizaciones no tocan la base de datos.

### Con Docker

```bash
docker build -t organigrama .
docker run -d --name organigrama -p 3001:3001 \
  -v organigrama-data:/app/data \
  -e ADMIN_PASSWORD='una-contraseña-segura' \
  --restart unless-stopped organigrama
```

La base de datos queda en el volumen `organigrama-data`.

**Respaldo:** basta con copiar la carpeta `data/`.

> Si se publica fuera de la red interna, ponlo detrás de HTTPS (por ejemplo IIS, Nginx o Caddy como proxy inverso).
