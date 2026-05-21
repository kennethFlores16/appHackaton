CREATE DATABASE IF NOT EXISTS agendacoche
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE agendacoche;

CREATE TABLE IF NOT EXISTS usuarios (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vehiculos (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS choferes (
  idChofer INT AUTO_INCREMENT PRIMARY KEY,
  idUsuario INT NOT NULL UNIQUE,
  noLicencia VARCHAR(18) NOT NULL UNIQUE,
  disponibilidad TINYINT NOT NULL DEFAULT 1,
  estadoActivo BIT NOT NULL DEFAULT b'1',
  CONSTRAINT fk_chofer_usuario
    FOREIGN KEY (idUsuario) REFERENCES usuarios(idUsuario)
    ON DELETE CASCADE,
  CONSTRAINT chk_chofer_disponibilidad CHECK (disponibilidad IN (1, 2))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS viajes (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS mantenimientos (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS incidencias (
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
) ENGINE=InnoDB;
