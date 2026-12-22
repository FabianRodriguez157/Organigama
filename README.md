# Organigrama interactivo

Organigrama de la empresa en forma de mapa: con zoom, búsqueda, login y base de datos.

- **Mapa**: las áreas aparecen como bloques de color. Se navega arrastrando y con la rueda del mouse. Al alejar la vista solo se ven los nombres en grande. Si te alejas o te mueves demasiado aparece el botón **Centrar organigrama** (también con la tecla `C` o el botón de mira junto al zoom).
- **Área**: al hacer clic se amplía con una animación y muestra a las personas con su cargo, el jefe arriba y las subáreas.
- **Persona**: al hacer clic se abre su tarjeta con teléfono y correo (con botón para copiar), a quién reporta y quiénes tiene a su cargo.
- **Buscador** (`Ctrl + K`): busca por nombre, cargo, correo o área.
- **Administrador**: arma el organigrama con «Agregar → Área nueva / Persona», indicando dónde va cada cosa y el color de cada área. También gestiona los usuarios (lector o administrador).
- **Excel**: importa muchas personas de una vez desde una plantilla, con vista previa antes de guardar. También exporta el organigrama actual.
- **Fondo**: puntitos animados. La cámara se desplaza un poco al mover el mouse.
- **Modo claro / oscuro**: en **Administrar → Ajustes → Apariencia** (Claro, Oscuro o Sistema), o con el botón de luna/sol de la barra superior, disponible para todos los usuarios. Cada navegador recuerda su elección.
- **Logo de la empresa**: en **Administrar → Ajustes → Empresa** se sube el logo (PNG, JPG, WebP o SVG, hasta 2 MB). Aparece en la barra superior, en el inicio de sesión y como icono de la pestaña. Las imágenes grandes se reducen solas a 512 px.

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

En **Administrar → Ajustes → Datos de ejemplo** se maneja una empresa ficticia, sin tocar tus datos:

- **Cargar datos de ejemplo**: agrega la empresa de ejemplo. Si ya tienes áreas, aparece al lado de ellas.
- **Ocultar / Mostrar**: los deja de mostrar a todos los usuarios sin borrarlos, y los vuelve a mostrar cuando quieras. Un área de ejemplo donde registraste a alguien se sigue viendo.
- **Restaurar ejemplo**: repone la empresa de ejemplo original.
- **Borrar ejemplo**: la elimina. Las áreas de ejemplo con datos tuyos se conservan.

También se puede cargar desde la consola con `npm run seed:demo` (o `npm run seed:demo -- --force` para reponerla).

**Ajustes → Limpiar organigrama → Vaciar todo** elimina todas las áreas y personas, incluidas las tuyas y las de ejemplo ocultas. Los usuarios y ajustes se mantienen. Importar un Excel en modo «Reemplazar» también borra todo.

## Agregar varias personas a la vez

En **Agregar → Persona** (o con el botón de persona de un área en el árbol), elige **Varias a la vez**: una fila por persona y se guardan todas juntas. También se pueden pegar celdas copiadas de Excel (Nombre, Cargo, Teléfono, Correo). El formulario queda abierto para seguir agregando.

## Una persona en varias áreas

Cada persona se registra una vez y puede aparecer en varias áreas con un cargo distinto en cada una (y como responsable, si corresponde). Su teléfono y correo son los mismos en todas, y en los totales se cuenta una sola vez.

- Al agregar una persona en un área, elige **Ya están registradas** y marca a una o varias.
- O al editarla, usa **También está en → Agregar a otra área**.
- En Excel, pon una fila por cada área. La primera es su área principal.

## Cuadros sin personas

Un área que solo es parte de la estructura puede definirse sin personas, para que en el organigrama no salga «0 personas»: al editarla, desmarca **Este cuadro lleva personas**. Para hacerlo con todas las que están en 0, usa **Marcar sin personas** sobre el árbol de **Estructura**. Si luego se agrega a alguien, el área vuelve sola a mostrar sus personas.

## Importar desde Excel

En **Administrar → Excel**:

1. **Descargar plantilla**. Cada fila es una persona, con estas columnas: Área, Área superior, Nombre, Cargo, Responsable (Jefe/Gerente/Director/Presidente), Teléfono, Correo, Reporta a, Color del área, Fila aparte (Sí: sus subáreas salen en una fila propia bajo el área superior) y Lleva personas (No: cuadro sin personas). Solo «Área» es obligatoria.
2. Llénala. El programa también reconoce otros nombres de columna habituales («Puesto», «Celular», «E-mail», «Depende de», «Jefe directo»…) y salta las filas de título que haya sobre los encabezados.
3. Elige el modo:
   - **Agregar / actualizar**: conserva lo actual. Reconoce a cada persona por su correo, o por nombre + área. Las celdas vacías no borran datos ya registrados.
   - **Reemplazar todo**: borra las áreas y personas actuales y deja solo lo del archivo. Los usuarios no se tocan.
4. Sube el archivo y revisa la **vista previa**: muestra cuántas áreas y personas se crearán o actualizarán, los errores (indicando la fila) y los avisos. No se guarda nada hasta pulsar **Importar**.

**Exportar organigrama actual** genera un Excel con el mismo formato. Sirve como respaldo, o para editar en Excel y volver a importar.

Notas: los nombres de área deben ser únicos, y en «Reporta a» conviene poner el correo del jefe, para evitar confusiones entre personas con el mismo nombre.

### Solo teléfonos y correos

En **Administrar → Personas** está la lista de todo el personal. El teléfono y el correo se escriben directamente en la tabla y se guardan al salir de la celda; los filtros «Sin correo» y «Sin teléfono» muestran lo que falta.

También se puede hacer por Excel: **Descargar plantilla** trae los nombres ya puestos, se llenan las columnas Teléfono y Correo, y **Subir Excel** muestra los cambios antes de guardarlos. No crea ni mueve personas, y las celdas vacías no borran nada. Reconoce los nombres sin importar mayúsculas, tildes ni el orden («PÉREZ SOTO ANA» = «Ana Pérez Soto»).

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
- `SESSION_COOKIE_SECURE`: `true` para que la cookie de sesión solo viaje por HTTPS (recomendado detrás de Cloudflare)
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

### En el servidor de la empresa (Docker Compose + Cloudflare Tunnel)

El proyecto sigue las reglas de la guía del servidor: carpeta propia, prefijo `organigrama_`, secretos en `.env`, `restart: unless-stopped` y volumen con nombre. Como `cloudflared` está instalado en Ubuntu (servicio systemd, opción B de la guía), la app se publica **solo en `127.0.0.1`**, nunca hacia la red. La base de datos es SQLite dentro del volumen `organigrama_data`, así que **no necesita un contenedor de PostgreSQL**.

| Contenedor | Qué hace | Puerto | Datos |
|---|---|---|---|
| `organigrama_web` | App completa (web + API), Node 24 | `127.0.0.1:${APP_PORT}` (por defecto 3001) | Volumen `organigrama_data` (base de datos) |

**Instalación (la primera vez):**

```bash
cd ~
git clone <URL-del-repositorio> organigrama
cd organigrama
cp .env.example .env
nano .env               # poner ADMIN_PASSWORD (openssl rand -base64 18)
chmod 600 .env
sudo ss -tlnp | grep :3001   # si sale algo, el puerto está ocupado: cambia APP_PORT en .env
docker compose up -d --build
docker compose ps       # debe salir "healthy"
```

**Cloudflare:** Zero Trust → Networks → Tunnels → (el túnel) → Public Hostname → Add:
- **Subdomain:** `organigrama` · **Domain:** el de la empresa
- **Service:** `HTTP` · **URL:** `localhost:3001` (o el `APP_PORT` del `.env`)

El túnel es el del servicio `cloudflared` de Ubuntu (el mismo del inventario); no hace falta crear otro.

Entra con el usuario `admin` y la contraseña del `.env`, y cámbiala en Ajustes. `ADMIN_PASSWORD` solo se usa la primera vez, con la base de datos vacía.

**Actualizar:**

```bash
cd ~/organigrama && git pull && docker compose up -d --build
```

El volumen no se toca: los datos del organigrama se conservan. Las columnas nuevas las agrega la app al arrancar.

**Comandos útiles:**

| Para… | Comando |
|---|---|
| Ver logs | `docker compose logs -f --tail=100 web` |
| Reiniciar | `docker compose restart web` |
| Cargar la empresa de ejemplo | `docker compose exec web npx tsx server/seed-demo.ts --force` |

**Respaldo** (copia consistente aunque la app esté en uso; agrégalo al script de respaldos del servidor). El logo es un archivo aparte, `/app/data/logo.*`; si se pierde, basta con volver a subirlo:

```bash
FECHA=$(date +%F)
cd ~/organigrama
docker compose exec -T web npx tsx server/backup.ts /app/data/respaldos/organigrama_$FECHA.db
docker cp organigrama_web:/app/data/respaldos/organigrama_$FECHA.db ~/respaldos/
docker compose exec -T web rm /app/data/respaldos/organigrama_$FECHA.db
```

Para restaurar: `docker compose stop web`, copia el respaldo como `/app/data/organigrama.db` dentro del volumen (por ejemplo con `docker run --rm -v organigrama_data:/datos -v ~/respaldos:/r alpine cp /r/<archivo>.db /datos/organigrama.db`, borrando antes `organigrama.db-wal` y `organigrama.db-shm`) y `docker compose start web`.

**Fila para el registro de servicios del servidor:**

| Sistema | Carpeta | Contenedores | Puerto host | Subdominio | Volúmenes a respaldar | Responsable |
|---|---|---|---|---|---|---|
| Organigrama | `~/organigrama` | `organigrama_web` | `127.0.0.1:3001` | `organigrama.<dominio>` | `organigrama_data` | Área de TI |

**Respaldo sin Docker:** `npm run backup` crea una copia en `data/respaldos/`.

> Si se publica fuera de la red interna, ponlo detrás de HTTPS (por ejemplo IIS, Nginx o Caddy como proxy inverso).
