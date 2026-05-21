const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const mysql = require("mysql2/promise");

loadEnvFile(path.join(__dirname, ".env"));

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const FUEL_LITERS_PER_KM = 0.09;

const DB_CONFIG = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "pulpito19",
  database: process.env.DB_NAME || "agendacoche",
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: false
};

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...valueParts] = trimmed.split("=");
    if (!process.env[key]) process.env[key] = valueParts.join("=").trim();
  }
}

class AppDatabase {
  constructor(config) {
    this.config = config;
    this.pool = null;
  }

  async init() {
    const bootstrap = await mysql.createConnection({
      host: this.config.host,
      port: this.config.port,
      user: this.config.user,
      password: this.config.password,
      multipleStatements: true
    });
    await bootstrap.query(`CREATE DATABASE IF NOT EXISTS \`${this.config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await bootstrap.end();

    this.pool = mysql.createPool(this.config);
    await this.createSchema();
    await this.seed();
    await this.refreshVehicleStates();
  }

  async createSchema() {
    const statements = [
      `CREATE TABLE IF NOT EXISTS usuarios (
        idUsuario INT AUTO_INCREMENT PRIMARY KEY,
        numeroControl VARCHAR(30) NOT NULL UNIQUE,
        nombre VARCHAR(30) NOT NULL,
        primerApellido VARCHAR(30) NOT NULL,
        segundoApellido VARCHAR(30) NOT NULL,
        rol VARCHAR(60) NOT NULL,
        telefono VARCHAR(60) NOT NULL,
        correoInstitucional VARCHAR(100) NOT NULL UNIQUE,
        estadoActivo BIT NOT NULL DEFAULT b'1',
        password_hash VARCHAR(160) NOT NULL,
        salt VARCHAR(64) NOT NULL,
        creadoEn TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS vehiculos (
        idVehiculo INT AUTO_INCREMENT PRIMARY KEY,
        matricula VARCHAR(15) NOT NULL UNIQUE,
        estadoVehiculo TINYINT NOT NULL DEFAULT 1,
        nivelGasolina TINYINT NOT NULL DEFAULT 4,
        capacidadPasajeros INT NOT NULL,
        fechaUltimoMantenimiento DATE NULL,
        kilometraje INT NOT NULL DEFAULT 0,
        estadoActivo BIT NOT NULL DEFAULT b'1',
        CONSTRAINT chk_vehiculo_estado CHECK (estadoVehiculo IN (1, 2, 3)),
        CONSTRAINT chk_vehiculo_gasolina CHECK (nivelGasolina BETWEEN 1 AND 4),
        CONSTRAINT chk_vehiculo_pasajeros CHECK (capacidadPasajeros > 0)
      ) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS choferes (
        idChofer INT AUTO_INCREMENT PRIMARY KEY,
        idUsuario INT NOT NULL UNIQUE,
        noLicencia VARCHAR(18) NOT NULL UNIQUE,
        disponibilidad TINYINT NOT NULL DEFAULT 1,
        estadoActivo BIT NOT NULL DEFAULT b'1',
        CONSTRAINT fk_chofer_usuario
          FOREIGN KEY (idUsuario) REFERENCES usuarios(idUsuario)
          ON DELETE CASCADE,
        CONSTRAINT chk_chofer_disponibilidad CHECK (disponibilidad IN (1, 2))
      ) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS viajes (
        idViaje INT AUTO_INCREMENT PRIMARY KEY,
        idVehiculo INT NOT NULL,
        idChofer INT NOT NULL,
        idUsuarioSolicita INT NOT NULL,
        estadoViaje TINYINT NOT NULL DEFAULT 1,
        motivo VARCHAR(75) NOT NULL,
        cantidadPasajeros INT NOT NULL,
        fechaSalida DATETIME NOT NULL,
        fechaLlegada DATETIME NOT NULL,
        origen VARCHAR(50) NOT NULL,
        destino VARCHAR(50) NOT NULL,
        kilometrajeSalida INT NULL,
        kilometrajeRegreso INT NULL,
        distanciaKm DECIMAL(10,2) NOT NULL DEFAULT 0,
        gasolinaEstimadaLitros DECIMAL(10,2) NOT NULL DEFAULT 0,
        creadoEn TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_viaje_vehiculo
          FOREIGN KEY (idVehiculo) REFERENCES vehiculos(idVehiculo),
        CONSTRAINT fk_viaje_chofer
          FOREIGN KEY (idChofer) REFERENCES choferes(idChofer),
        CONSTRAINT fk_viaje_usuario
          FOREIGN KEY (idUsuarioSolicita) REFERENCES usuarios(idUsuario),
        CONSTRAINT chk_viaje_estado CHECK (estadoViaje IN (1, 2, 3, 4)),
        CONSTRAINT chk_viaje_pasajeros CHECK (cantidadPasajeros > 0)
      ) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS mantenimientos (
        idMantenimiento INT AUTO_INCREMENT PRIMARY KEY,
        idVehiculo INT NOT NULL,
        tipoMantenimiento TINYINT NOT NULL,
        descripcion VARCHAR(250) NOT NULL,
        fechaProgramada DATE NOT NULL,
        fechaCompletado DATE NULL,
        estadoMantenimiento TINYINT NOT NULL DEFAULT 1,
        kilometrajeServicio INT NOT NULL DEFAULT 0,
        observaciones VARCHAR(255) NULL,
        CONSTRAINT fk_mantenimiento_vehiculo
          FOREIGN KEY (idVehiculo) REFERENCES vehiculos(idVehiculo),
        CONSTRAINT chk_mantenimiento_estado CHECK (estadoMantenimiento IN (1, 2, 3))
      ) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS incidencias (
        idIncidencia INT AUTO_INCREMENT PRIMARY KEY,
        idVehiculo INT NOT NULL,
        idViaje INT NULL,
        descripcion VARCHAR(250) NOT NULL,
        estadoIncidencia TINYINT NOT NULL DEFAULT 1,
        fechaReporte DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        fechaAtencion DATETIME NULL,
        CONSTRAINT fk_incidencia_vehiculo
          FOREIGN KEY (idVehiculo) REFERENCES vehiculos(idVehiculo),
        CONSTRAINT fk_incidencia_viaje
          FOREIGN KEY (idViaje) REFERENCES viajes(idViaje)
          ON DELETE SET NULL,
        CONSTRAINT chk_incidencia_estado CHECK (estadoIncidencia IN (1, 2, 3))
      ) ENGINE=InnoDB`
    ];

    for (const statement of statements) await this.pool.query(statement);
  }

  async seed() {
    const [[row]] = await this.pool.query("SELECT COUNT(*) AS total FROM usuarios");
    if (row.total > 0) return;

    const admin = await this.createUser({
      numeroControl: "ADM-001",
      nombre: "Admin",
      primerApellido: "Agenda",
      segundoApellido: "Vehicular",
      rol: "Administrativo",
      telefono: "333-000-1111",
      correoInstitucional: "admin@tsj.edu.mx",
      password: "123456"
    });
    const docente = await this.createUser({
      numeroControl: "DOC-1020",
      nombre: "Mariana",
      primerApellido: "Lopez",
      segundoApellido: "Rios",
      rol: "Docente",
      telefono: "333-555-1010",
      correoInstitucional: "mariana.lopez@tsj.edu.mx",
      password: "123456"
    });
    const choferUser = await this.createUser({
      numeroControl: "CHF-204",
      nombre: "Carlos",
      primerApellido: "Ramirez",
      segundoApellido: "Vega",
      rol: "Chofer",
      telefono: "333-200-4400",
      correoInstitucional: "carlos.ramirez@tsj.edu.mx",
      password: "123456"
    });
    const choferUser2 = await this.createUser({
      numeroControl: "CHF-205",
      nombre: "Laura",
      primerApellido: "Torres",
      segundoApellido: "Mora",
      rol: "Chofer",
      telefono: "333-200-4401",
      correoInstitucional: "laura.torres@tsj.edu.mx",
      password: "123456"
    });

    const [vehiculoResult] = await this.pool.execute(
      `INSERT INTO vehiculos (matricula, estadoVehiculo, nivelGasolina, capacidadPasajeros, fechaUltimoMantenimiento, kilometraje)
       VALUES
       ('JLS-248-A', 1, 4, 5, '2026-04-28', 38420),
       ('TEC-901-B', 1, 3, 12, '2026-04-10', 71200),
       ('VAN-332-C', 3, 2, 15, '2026-03-18', 92810)`
    );
    void vehiculoResult;

    const chofer1 = await this.createDriver(choferUser.idUsuario, "LIC-JAL-004829");
    const chofer2 = await this.createDriver(choferUser2.idUsuario, "LIC-JAL-004830");

    await this.createTrip({
      idVehiculo: 1,
      idChofer: chofer1.idChofer,
      idUsuarioSolicita: docente.idUsuario,
      motivo: "Visita academica",
      cantidadPasajeros: 4,
      fechaSalida: "2026-05-21 08:00:00",
      fechaLlegada: "2026-05-21 14:00:00",
      origen: "Campus principal",
      destino: "Centro de innovacion",
      kilometrajeSalida: 38420,
      distanciaKm: 96
    });
    await this.createMaintenance({
      idVehiculo: 2,
      tipoMantenimiento: 1,
      descripcion: "Cambio de aceite y revision de frenos",
      fechaProgramada: "2026-05-23",
      estadoMantenimiento: 1,
      kilometrajeServicio: 71200,
      observaciones: "Servicio preventivo programado."
    });
    await this.createIncident({
      idVehiculo: 3,
      idViaje: null,
      descripcion: "Falla reportada en sistema de enfriamiento.",
      estadoIncidencia: 2
    });
    await this.createTrip({
      idVehiculo: 2,
      idChofer: chofer2.idChofer,
      idUsuarioSolicita: admin.idUsuario,
      motivo: "Entrega administrativa",
      cantidadPasajeros: 6,
      fechaSalida: "2026-05-26 09:00:00",
      fechaLlegada: "2026-05-26 17:00:00",
      origen: "Campus principal",
      destino: "Secretaria estatal",
      kilometrajeSalida: 71200,
      distanciaKm: 130
    });
  }

  hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
    const passwordHash = crypto.pbkdf2Sync(password, salt, 120000, 64, "sha512").toString("hex");
    return { salt, passwordHash };
  }

  async createUser(data) {
    const { salt, passwordHash } = this.hashPassword(String(data.password || "123456"));
    const [result] = await this.pool.execute(
      `INSERT INTO usuarios
       (numeroControl, nombre, primerApellido, segundoApellido, rol, telefono, correoInstitucional, password_hash, salt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.numeroControl.trim(),
        data.nombre.trim(),
        data.primerApellido.trim(),
        data.segundoApellido.trim(),
        data.rol.trim(),
        data.telefono.trim(),
        data.correoInstitucional.trim().toLowerCase(),
        passwordHash,
        salt
      ]
    );
    return this.findUserById(result.insertId);
  }

  async createDriver(idUsuario, noLicencia) {
    const [result] = await this.pool.execute(
      `INSERT INTO choferes (idUsuario, noLicencia) VALUES (?, ?)`,
      [idUsuario, noLicencia.trim()]
    );
    const [[chofer]] = await this.pool.execute("SELECT * FROM choferes WHERE idChofer = ?", [result.insertId]);
    return chofer;
  }

  async findUserById(id) {
    const [[user]] = await this.pool.execute(
      `SELECT idUsuario, numeroControl, nombre, primerApellido, segundoApellido, rol, telefono, correoInstitucional, estadoActivo, creadoEn
       FROM usuarios WHERE idUsuario = ?`,
      [id]
    );
    return user;
  }

  async findUserForLogin(identifier) {
    const [[user]] = await this.pool.execute(
      `SELECT * FROM usuarios WHERE correoInstitucional = ? OR numeroControl = ?`,
      [identifier.toLowerCase(), identifier]
    );
    return user;
  }

  verifyPassword(user, password) {
    const { passwordHash } = this.hashPassword(password, user.salt);
    return crypto.timingSafeEqual(Buffer.from(passwordHash, "hex"), Buffer.from(user.password_hash, "hex"));
  }

  async dashboard() {
    const [[vehiculos]] = await this.pool.query(`
      SELECT
        COUNT(*) AS total,
        SUM(estadoVehiculo = 1 AND estadoActivo = b'1') AS disponibles,
        SUM(estadoVehiculo = 3) AS averiados,
        AVG(nivelGasolina) AS gasolinaPromedio
      FROM vehiculos
    `);
    const [[viajes]] = await this.pool.query(`
      SELECT COUNT(*) AS programados
      FROM viajes
      WHERE estadoViaje IN (1, 2) AND fechaLlegada >= NOW()
    `);
    const [[incidencias]] = await this.pool.query(`
      SELECT COUNT(*) AS abiertas
      FROM incidencias
      WHERE estadoIncidencia IN (1, 2)
    `);
    const [[choferes]] = await this.pool.query(`
      SELECT COUNT(*) AS disponibles
      FROM choferes
      WHERE disponibilidad = 1 AND estadoActivo = b'1'
    `);
    return { vehiculos, viajes, incidencias, choferes, fuelLitersPerKm: FUEL_LITERS_PER_KM };
  }

  async listUsers() {
    const [users] = await this.pool.query(`
      SELECT idUsuario, numeroControl, nombre, primerApellido, segundoApellido, rol, telefono, correoInstitucional
      FROM usuarios
      WHERE estadoActivo = b'1'
      ORDER BY nombre
    `);
    return users;
  }

  async listVehicles() {
    const [vehicles] = await this.pool.query(`
      SELECT v.*,
        (SELECT COUNT(*) FROM viajes vi WHERE vi.idVehiculo = v.idVehiculo AND vi.estadoViaje IN (1, 2) AND vi.fechaLlegada >= NOW()) AS viajesActivos,
        (SELECT COUNT(*) FROM incidencias i WHERE i.idVehiculo = v.idVehiculo AND i.estadoIncidencia IN (1, 2)) AS incidenciasAbiertas
      FROM vehiculos v
      ORDER BY v.estadoActivo DESC, v.estadoVehiculo ASC, v.matricula ASC
    `);
    return vehicles;
  }

  async createVehicle(data) {
    this.assertNumber(data.capacidadPasajeros, "La capacidad de pasajeros debe ser numerica.");
    this.assertNumber(data.kilometraje, "El kilometraje debe ser numerico.");
    const [result] = await this.pool.execute(
      `INSERT INTO vehiculos
       (matricula, estadoVehiculo, nivelGasolina, capacidadPasajeros, fechaUltimoMantenimiento, kilometraje, estadoActivo)
       VALUES (?, ?, ?, ?, ?, ?, b'1')`,
      [
        data.matricula.trim().toUpperCase(),
        Number(data.estadoVehiculo || 1),
        Number(data.nivelGasolina || 4),
        Number(data.capacidadPasajeros),
        data.fechaUltimoMantenimiento || null,
        Number(data.kilometraje)
      ]
    );
    const [[vehicle]] = await this.pool.execute("SELECT * FROM vehiculos WHERE idVehiculo = ?", [result.insertId]);
    return vehicle;
  }

  async listDrivers() {
    const [drivers] = await this.pool.query(`
      SELECT c.idChofer, c.idUsuario, c.noLicencia, c.disponibilidad, c.estadoActivo,
        u.numeroControl, u.nombre, u.primerApellido, u.segundoApellido, u.telefono, u.correoInstitucional,
        CONCAT(u.nombre, ' ', u.primerApellido, ' ', u.segundoApellido) AS nombreCompleto
      FROM choferes c
      JOIN usuarios u ON u.idUsuario = c.idUsuario
      ORDER BY c.disponibilidad ASC, u.nombre ASC
    `);
    return drivers;
  }

  async listTrips() {
    const [trips] = await this.pool.query(`
      SELECT vi.*,
        ve.matricula,
        ve.capacidadPasajeros,
        ve.nivelGasolina,
        CONCAT(uc.nombre, ' ', uc.primerApellido) AS chofer,
        CONCAT(us.nombre, ' ', us.primerApellido) AS solicitante,
        us.numeroControl
      FROM viajes vi
      JOIN vehiculos ve ON ve.idVehiculo = vi.idVehiculo
      JOIN choferes ch ON ch.idChofer = vi.idChofer
      JOIN usuarios uc ON uc.idUsuario = ch.idUsuario
      JOIN usuarios us ON us.idUsuario = vi.idUsuarioSolicita
      ORDER BY vi.fechaSalida ASC
    `);
    return trips;
  }

  async createTrip(data) {
    this.assertRequired(data, ["idVehiculo", "idChofer", "idUsuarioSolicita", "motivo", "cantidadPasajeros", "fechaSalida", "fechaLlegada", "origen", "destino"]);
    const fechaSalida = this.parseDateTime(data.fechaSalida, "La fecha de salida no es valida.");
    const fechaLlegada = this.parseDateTime(data.fechaLlegada, "La fecha de llegada no es valida.");
    if (fechaSalida >= fechaLlegada) throw this.error("La fecha de salida debe ser anterior a la llegada.", 400);

    const [[vehicle]] = await this.pool.execute("SELECT * FROM vehiculos WHERE idVehiculo = ? AND estadoActivo = b'1'", [Number(data.idVehiculo)]);
    if (!vehicle) throw this.error("El vehiculo no existe o esta inactivo.", 404);
    if (vehicle.estadoVehiculo === 3) throw this.error("El vehiculo esta averiado y no puede reservarse.", 409);
    if (Number(data.cantidadPasajeros) > vehicle.capacidadPasajeros) {
      throw this.error(`La capacidad maxima del vehiculo es ${vehicle.capacidadPasajeros} pasajeros.`, 400);
    }

    const [[driver]] = await this.pool.execute("SELECT * FROM choferes WHERE idChofer = ? AND estadoActivo = b'1'", [Number(data.idChofer)]);
    if (!driver || driver.disponibilidad !== 1) throw this.error("El chofer no esta disponible.", 409);

    const [vehicleOverlap] = await this.pool.execute(
      `SELECT idViaje FROM viajes
       WHERE idVehiculo = ? AND estadoViaje IN (1, 2)
       AND fechaSalida < ? AND fechaLlegada > ?
       LIMIT 1`,
      [Number(data.idVehiculo), fechaLlegada, fechaSalida]
    );
    if (vehicleOverlap.length) throw this.error("El vehiculo ya tiene una reserva en ese horario.", 409);

    const [driverOverlap] = await this.pool.execute(
      `SELECT idViaje FROM viajes
       WHERE idChofer = ? AND estadoViaje IN (1, 2)
       AND fechaSalida < ? AND fechaLlegada > ?
       LIMIT 1`,
      [Number(data.idChofer), fechaLlegada, fechaSalida]
    );
    if (driverOverlap.length) throw this.error("El chofer ya esta asignado en ese horario.", 409);

    const distance = Number(data.distanciaKm || 0);
    if (Number.isNaN(distance) || distance < 0) throw this.error("La distancia debe ser mayor o igual a cero.", 400);
    const estimatedFuel = Number((distance * FUEL_LITERS_PER_KM).toFixed(2));

    const [result] = await this.pool.execute(
      `INSERT INTO viajes
       (idVehiculo, idChofer, idUsuarioSolicita, estadoViaje, motivo, cantidadPasajeros, fechaSalida, fechaLlegada,
        origen, destino, kilometrajeSalida, kilometrajeRegreso, distanciaKm, gasolinaEstimadaLitros)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(data.idVehiculo),
        Number(data.idChofer),
        Number(data.idUsuarioSolicita),
        Number(data.estadoViaje || 1),
        data.motivo.trim(),
        Number(data.cantidadPasajeros),
        fechaSalida,
        fechaLlegada,
        data.origen.trim(),
        data.destino.trim(),
        data.kilometrajeSalida ? Number(data.kilometrajeSalida) : null,
        data.kilometrajeRegreso ? Number(data.kilometrajeRegreso) : null,
        distance,
        estimatedFuel
      ]
    );
    await this.pool.execute("UPDATE vehiculos SET estadoVehiculo = 2 WHERE idVehiculo = ? AND estadoVehiculo = 1", [Number(data.idVehiculo)]);
    await this.refreshVehicleStates();
    const [trips] = await this.pool.execute("SELECT * FROM viajes WHERE idViaje = ?", [result.insertId]);
    return trips[0];
  }

  async listMaintenance() {
    const [items] = await this.pool.query(`
      SELECT m.*, v.matricula
      FROM mantenimientos m
      JOIN vehiculos v ON v.idVehiculo = m.idVehiculo
      ORDER BY m.fechaProgramada ASC, m.idMantenimiento DESC
    `);
    return items;
  }

  async createMaintenance(data) {
    this.assertRequired(data, ["idVehiculo", "tipoMantenimiento", "descripcion", "fechaProgramada", "estadoMantenimiento", "kilometrajeServicio"]);
    const [result] = await this.pool.execute(
      `INSERT INTO mantenimientos
       (idVehiculo, tipoMantenimiento, descripcion, fechaProgramada, fechaCompletado, estadoMantenimiento, kilometrajeServicio, observaciones)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(data.idVehiculo),
        Number(data.tipoMantenimiento),
        data.descripcion.trim(),
        data.fechaProgramada,
        data.fechaCompletado || null,
        Number(data.estadoMantenimiento || 1),
        Number(data.kilometrajeServicio || 0),
        data.observaciones || null
      ]
    );
    const [[maintenance]] = await this.pool.execute("SELECT * FROM mantenimientos WHERE idMantenimiento = ?", [result.insertId]);
    return maintenance;
  }

  async completeMaintenance(id) {
    await this.pool.execute(
      `UPDATE mantenimientos SET estadoMantenimiento = 3, fechaCompletado = CURDATE() WHERE idMantenimiento = ?`,
      [Number(id)]
    );
    const [[maintenance]] = await this.pool.execute("SELECT * FROM mantenimientos WHERE idMantenimiento = ?", [Number(id)]);
    return maintenance;
  }

  async listIncidents() {
    const [items] = await this.pool.query(`
      SELECT i.*, v.matricula, vi.destino
      FROM incidencias i
      JOIN vehiculos v ON v.idVehiculo = i.idVehiculo
      LEFT JOIN viajes vi ON vi.idViaje = i.idViaje
      ORDER BY i.estadoIncidencia ASC, i.fechaReporte DESC
    `);
    return items;
  }

  async createIncident(data) {
    this.assertRequired(data, ["idVehiculo", "descripcion"]);
    const [result] = await this.pool.execute(
      `INSERT INTO incidencias (idVehiculo, idViaje, descripcion, estadoIncidencia)
       VALUES (?, ?, ?, ?)`,
      [
        Number(data.idVehiculo),
        data.idViaje ? Number(data.idViaje) : null,
        data.descripcion.trim(),
        Number(data.estadoIncidencia || 1)
      ]
    );
    if (Number(data.estadoIncidencia || 1) !== 3) {
      await this.pool.execute("UPDATE vehiculos SET estadoVehiculo = 3 WHERE idVehiculo = ?", [Number(data.idVehiculo)]);
    }
    await this.refreshVehicleStates();
    const [[incident]] = await this.pool.execute("SELECT * FROM incidencias WHERE idIncidencia = ?", [result.insertId]);
    return incident;
  }

  async updateIncident(id, estadoIncidencia) {
    const state = Number(estadoIncidencia);
    const dateSql = state === 3 ? ", fechaAtencion = NOW()" : "";
    await this.pool.execute(
      `UPDATE incidencias SET estadoIncidencia = ?${dateSql} WHERE idIncidencia = ?`,
      [state, Number(id)]
    );
    const [[incident]] = await this.pool.execute("SELECT * FROM incidencias WHERE idIncidencia = ?", [Number(id)]);
    if (incident && state === 3) {
      const [openIncidents] = await this.pool.execute(
        "SELECT idIncidencia FROM incidencias WHERE idVehiculo = ? AND estadoIncidencia IN (1, 2) LIMIT 1",
        [incident.idVehiculo]
      );
      if (!openIncidents.length) await this.pool.execute("UPDATE vehiculos SET estadoVehiculo = 1 WHERE idVehiculo = ?", [incident.idVehiculo]);
    }
    await this.refreshVehicleStates();
    return incident;
  }

  async refreshVehicleStates() {
    await this.pool.query(`
      UPDATE vehiculos v
      SET estadoVehiculo = CASE
        WHEN EXISTS (
          SELECT 1 FROM incidencias i
          WHERE i.idVehiculo = v.idVehiculo
          AND i.estadoIncidencia IN (1, 2)
        ) THEN 3
        WHEN EXISTS (
          SELECT 1 FROM viajes vi
          WHERE vi.idVehiculo = v.idVehiculo
          AND vi.estadoViaje IN (1, 2)
          AND NOW() BETWEEN vi.fechaSalida AND vi.fechaLlegada
        ) THEN 2
        ELSE 1
      END
      WHERE v.estadoActivo = b'1'
    `);
  }

  async schedule() {
    const [trips] = await this.pool.query(`
      SELECT idViaje AS id, 'viaje' AS tipo, fechaSalida AS fecha, fechaLlegada, destino AS titulo, motivo AS detalle, matricula
      FROM viajes v
      JOIN vehiculos ve ON ve.idVehiculo = v.idVehiculo
      WHERE estadoViaje IN (1, 2)
      ORDER BY fechaSalida
    `);
    const [maintenance] = await this.pool.query(`
      SELECT idMantenimiento AS id, 'mantenimiento' AS tipo, fechaProgramada AS fecha, NULL AS fechaLlegada,
        descripcion AS titulo, observaciones AS detalle, matricula
      FROM mantenimientos m
      JOIN vehiculos ve ON ve.idVehiculo = m.idVehiculo
      WHERE estadoMantenimiento IN (1, 2)
      ORDER BY fechaProgramada
    `);
    return [...trips, ...maintenance].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  }

  assertRequired(data, fields) {
    const missing = fields.filter((field) => !String(data[field] ?? "").trim());
    if (missing.length) throw this.error(`Faltan datos: ${missing.join(", ")}.`, 400);
  }

  assertNumber(value, message) {
    if (Number.isNaN(Number(value))) throw this.error(message, 400);
  }

  parseDateTime(value, message) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw this.error(message, 400);
    return parsed;
  }

  error(message, status = 500) {
    const error = new Error(message);
    error.status = status;
    return error;
  }
}

class SessionManager {
  constructor() {
    this.sessions = new Map();
  }

  create(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    this.sessions.set(token, userId);
    return token;
  }

  getUserId(token) {
    return this.sessions.get(token);
  }

  delete(token) {
    this.sessions.delete(token);
  }
}

class AppServer {
  constructor(database, sessions) {
    this.database = database;
    this.sessions = sessions;
    this.server = http.createServer(this.handle.bind(this));
  }

  listen(port) {
    this.server.listen(port, () => {
      console.log(`Servidor listo en http://localhost:${port}`);
      console.log(`Base MySQL: ${this.database.config.database}`);
    });
  }

  async handle(req, res) {
    try {
      if (req.url.startsWith("/api/")) {
        await this.handleApi(req, res);
        return;
      }
      this.serveStatic(req, res);
    } catch (error) {
      this.json(res, error.status || 500, { error: error.message || "Error del servidor." });
    }
  }

  async handleApi(req, res) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await this.readJson(req) : {};

    if (req.method === "POST" && url.pathname === "/api/login") return this.login(res, body);
    if (req.method === "POST" && url.pathname === "/api/logout") return this.logout(req, res);

    const user = await this.requireUser(req);
    if (req.method === "GET" && url.pathname === "/api/me") return this.json(res, 200, { user });
    if (req.method === "GET" && url.pathname === "/api/dashboard") return this.json(res, 200, { dashboard: await this.database.dashboard() });
    if (req.method === "GET" && url.pathname === "/api/usuarios") return this.json(res, 200, { usuarios: await this.database.listUsers() });
    if (req.method === "GET" && url.pathname === "/api/choferes") return this.json(res, 200, { choferes: await this.database.listDrivers() });
    if (req.method === "GET" && url.pathname === "/api/vehiculos") return this.json(res, 200, { vehiculos: await this.database.listVehicles() });
    if (req.method === "POST" && url.pathname === "/api/vehiculos") return this.json(res, 201, { vehiculo: await this.database.createVehicle(body) });
    if (req.method === "GET" && url.pathname === "/api/viajes") return this.json(res, 200, { viajes: await this.database.listTrips() });
    if (req.method === "POST" && url.pathname === "/api/viajes") return this.json(res, 201, { viaje: await this.database.createTrip(body) });
    if (req.method === "GET" && url.pathname === "/api/mantenimientos") return this.json(res, 200, { mantenimientos: await this.database.listMaintenance() });
    if (req.method === "POST" && url.pathname === "/api/mantenimientos") return this.json(res, 201, { mantenimiento: await this.database.createMaintenance(body) });
    if (req.method === "PATCH" && url.pathname.match(/^\/api\/mantenimientos\/\d+$/)) {
      return this.json(res, 200, { mantenimiento: await this.database.completeMaintenance(url.pathname.split("/").pop()) });
    }
    if (req.method === "GET" && url.pathname === "/api/incidencias") return this.json(res, 200, { incidencias: await this.database.listIncidents() });
    if (req.method === "POST" && url.pathname === "/api/incidencias") return this.json(res, 201, { incidencia: await this.database.createIncident(body) });
    if (req.method === "PATCH" && url.pathname.match(/^\/api\/incidencias\/\d+$/)) {
      return this.json(res, 200, { incidencia: await this.database.updateIncident(url.pathname.split("/").pop(), body.estadoIncidencia) });
    }
    if (req.method === "GET" && url.pathname === "/api/calendario") return this.json(res, 200, { eventos: await this.database.schedule() });

    this.json(res, 404, { error: "Ruta no encontrada." });
  }

  async login(res, body) {
    this.required(body, ["username", "password"]);
    const user = await this.database.findUserForLogin(String(body.username).trim());
    if (!user || !this.database.verifyPassword(user, String(body.password))) this.fail(401, "Usuario o contrasena incorrectos.");
    if (!user.estadoActivo[0]) this.fail(403, "El usuario esta inactivo.");
    const token = this.sessions.create(user.idUsuario);
    this.json(res, 200, { token, user: await this.database.findUserById(user.idUsuario) });
  }

  logout(req, res) {
    const token = this.getToken(req);
    if (token) this.sessions.delete(token);
    this.json(res, 200, { ok: true });
  }

  async requireUser(req) {
    const token = this.getToken(req);
    const userId = token ? this.sessions.getUserId(token) : null;
    const user = userId ? await this.database.findUserById(userId) : null;
    if (!user) this.fail(401, "Inicia sesion para continuar.");
    return user;
  }

  getToken(req) {
    const auth = req.headers.authorization || "";
    return auth.startsWith("Bearer ") ? auth.slice(7) : "";
  }

  required(body, fields) {
    const missing = fields.filter((field) => !String(body[field] || "").trim());
    if (missing.length) this.fail(400, `Faltan datos: ${missing.join(", ")}.`);
  }

  fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
  }

  readJson(req) {
    return new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
        if (raw.length > 1_000_000) {
          reject(Object.assign(new Error("Solicitud demasiado grande."), { status: 413 }));
        }
      });
      req.on("end", () => {
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(Object.assign(new Error("JSON invalido."), { status: 400 }));
        }
      });
    });
  }

  serveStatic(req, res) {
    const cleanPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
    const requested = cleanPath === "/" ? "/index.html" : cleanPath;
    const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
    if (!filePath.startsWith(PUBLIC_DIR)) return this.json(res, 403, { error: "Acceso denegado." });
    fs.readFile(filePath, (error, content) => {
      if (error) {
        fs.readFile(path.join(PUBLIC_DIR, "index.html"), (fallbackError, fallback) => {
          if (fallbackError) return this.json(res, 404, { error: "Archivo no encontrado." });
          this.sendFile(res, path.join(PUBLIC_DIR, "index.html"), fallback);
        });
        return;
      }
      this.sendFile(res, filePath, content);
    });
  }

  sendFile(res, filePath, content) {
    const ext = path.extname(filePath).toLowerCase();
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(content);
  }

  json(res, status, data) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
  }
}

async function main() {
  const database = new AppDatabase(DB_CONFIG);
  await database.init();
  const sessions = new SessionManager();
  new AppServer(database, sessions).listen(PORT);
}

main().catch((error) => {
  console.error("No se pudo iniciar la aplicacion.");
  console.error(error.message);
  process.exit(1);
});
