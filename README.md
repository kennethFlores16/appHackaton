# Agendador de Viajes

Aplicacion web para administrar agenda vehicular, disponibilidad de choferes, gasolina, mantenimientos e incidencias.

## Requisitos

- Node.js
- MySQL Server

## Inicio rapido

```bash
npm.cmd install
npm.cmd start
```

La app queda disponible en `http://localhost:3000`.

## Base de datos

El servidor crea automaticamente la base de datos `agendacoche`, sus tablas y datos de prueba al arrancar.

Tambien puedes revisar o ejecutar el modelo en `database/schema.sql`.

Si necesitas cambiar credenciales de MySQL, crea un archivo `.env` en esta carpeta:

```txt
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=tu_contrasena
DB_NAME=agendacoche
```

## Usuario de prueba

```txt
admin@tsj.edu.mx / 123456
ADM-001 / 123456
```

## Funciones incluidas

- Login administrativo.
- Panel de inicio con resumen de flota.
- Bitacora de vehiculos con estado, gasolina, kilometraje y capacidad.
- Calendario de viajes y servicios.
- Reserva de vehiculos con validacion de solapamiento de vehiculo y chofer.
- Calculo de gasolina estimada por kilometro: `0.09 L/km`.
- Programacion y cierre de mantenimientos.
- Registro y seguimiento de incidencias: reportado, en proceso y atendido.
