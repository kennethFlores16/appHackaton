const VEHICLE_STATES = {
  1: "Disponible",
  2: "En viaje",
  3: "Averiado"
};

const GAS_STATES = {
  1: "1/4",
  2: "1/2",
  3: "3/4",
  4: "Lleno"
};

const TRIP_STATES = {
  1: "Programado",
  2: "En curso",
  3: "Finalizado",
  4: "Cancelado"
};

const MAINTENANCE_TYPES = {
  1: "Cambio de aceite",
  2: "Frenos",
  3: "Llantas",
  4: "Revision general"
};

const MAINTENANCE_STATES = {
  1: "Programado",
  2: "En proceso",
  3: "Completado"
};

const INCIDENT_STATES = {
  1: "Reportado",
  2: "En proceso",
  3: "Atendido"
};

class ApiClient {
  constructor() {
    this.token = localStorage.getItem("agendacoche_token") || "";
  }

  setToken(token) {
    this.token = token;
    if (token) localStorage.setItem("agendacoche_token", token);
    else localStorage.removeItem("agendacoche_token");
  }

  async request(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(options.headers || {})
      }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo completar la accion.");
    return data;
  }

  login(credentials) {
    return this.request("/api/login", { method: "POST", body: JSON.stringify(credentials) });
  }

  me() {
    return this.request("/api/me");
  }

  logout() {
    return this.request("/api/logout", { method: "POST", body: "{}" });
  }
}

class View {
  constructor(app) {
    this.app = app;
  }

  html(strings, ...values) {
    return strings.reduce((result, string, index) => result + string + (values[index] ?? ""), "");
  }

  formatDate(value) {
    if (!value) return "Sin fecha";
    return new Date(value).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
  }

  formatDateTime(value) {
    if (!value) return "Sin fecha";
    return new Date(value).toLocaleString("es-MX", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  option(items, valueKey, labelFn, selectedValue = "") {
    return items.map((item) => {
      const value = item[valueKey];
      const selected = String(value) === String(selectedValue) ? "selected" : "";
      return `<option value="${value}" ${selected}>${labelFn(item)}</option>`;
    }).join("");
  }
}

class AuthView extends View {
  render() {
    this.app.root.innerHTML = this.html`
      <main class="login-page">
        <section class="login-brand">
          <div class="brand-lockup">
            <div class="mark">TSJ</div>
            <div>
              <strong>Tecnologico<br>Superior<br>de Jalisco</strong>
            </div>
          </div>
          <h1>AGENDADOR<br>DE<br>VIAJES</h1>
        </section>
        <section class="login-panel">
          <form id="login-form" class="login-card">
            <h2>INICIA SESION</h2>
            <p>Bienvenido al panel administrativo.</p>
            <label>
              Correo corporativo o numero de control
              <input name="username" autocomplete="username" placeholder="admin@tsj.edu.mx" required>
            </label>
            <label>
              Contrasena
              <input name="password" type="password" autocomplete="current-password" placeholder="123456" required>
            </label>
            <div class="login-meta">
              <span>Usuario demo: admin@tsj.edu.mx</span>
              <span>123456</span>
            </div>
            <button class="solid" type="submit">ACCEDER AL PANEL</button>
            <div class="message" id="auth-message"></div>
          </form>
        </section>
      </main>
    `;
    document.querySelector("#login-form").addEventListener("submit", this.submit.bind(this));
  }

  async submit(event) {
    event.preventDefault();
    const message = document.querySelector("#auth-message");
    message.textContent = "";
    const payload = Object.fromEntries(new FormData(event.target).entries());
    try {
      await this.app.login(payload);
    } catch (error) {
      message.textContent = error.message;
    }
  }
}

class DashboardView extends View {
  constructor(app, user) {
    super(app);
    this.user = user;
    this.section = "inicio";
    this.cache = {};
    this.month = new Date(2026, 4, 1);
  }

  async render() {
    this.app.root.innerHTML = this.shell();
    this.bindShell();
    await this.loadCoreData();
    await this.renderSection();
  }

  shell() {
    return this.html`
      <main class="app-shell">
        <aside class="rail">
          <div class="brand-lockup compact">
            <div class="mark">TSJ</div>
            <strong>Tecnologico<br>Superior<br>de Jalisco</strong>
          </div>
          <nav>
            <button class="${this.section === "inicio" ? "active" : ""}" data-section="inicio">Panel de inicio</button>
            <button class="${this.section === "bitacora" ? "active" : ""}" data-section="bitacora">Bitacora de vehiculos</button>
            <button class="${this.section === "calendario" ? "active" : ""}" data-section="calendario">Calendario de viajes</button>
            <button class="${this.section === "mantenimiento" ? "active" : ""}" data-section="mantenimiento">Mantenimiento</button>
            <button class="${this.section === "incidencias" ? "active" : ""}" data-section="incidencias">Incidencias</button>
          </nav>
          <button class="ghost stretch" data-action="logout">Cerrar sesion</button>
        </aside>
        <section class="workspace">
          <header class="topbar">
            <div>
              <span class="eyebrow">${this.user.rol} - ${this.user.numeroControl}</span>
              <h1 id="page-title">Panel de inicio</h1>
            </div>
            <div class="user-pill">${this.user.nombre} ${this.user.primerApellido}</div>
          </header>
          <div id="view" class="view"></div>
        </section>
      </main>
    `;
  }

  bindShell() {
    document.querySelectorAll("[data-section]").forEach((button) => {
      button.addEventListener("click", () => {
        this.section = button.dataset.section;
        this.render();
      });
    });
    document.querySelector("[data-action='logout']").addEventListener("click", () => this.app.logout());
  }

  async loadCoreData() {
    const [dashboard, vehicles, drivers, users, trips, maintenance, incidents, events] = await Promise.all([
      this.app.api.request("/api/dashboard"),
      this.app.api.request("/api/vehiculos"),
      this.app.api.request("/api/choferes"),
      this.app.api.request("/api/usuarios"),
      this.app.api.request("/api/viajes"),
      this.app.api.request("/api/mantenimientos"),
      this.app.api.request("/api/incidencias"),
      this.app.api.request("/api/calendario")
    ]);
    this.cache = {
      dashboard: dashboard.dashboard,
      vehicles: vehicles.vehiculos,
      drivers: drivers.choferes,
      users: users.usuarios,
      trips: trips.viajes,
      maintenance: maintenance.mantenimientos,
      incidents: incidents.incidencias,
      events: events.eventos
    };
  }

  async renderSection() {
    const title = {
      inicio: "PANEL DE INICIO",
      bitacora: "BITACORA DE VEHICULOS",
      calendario: "MAYO 2026",
      mantenimiento: "MANTENIMIENTO DE FLOTA",
      incidencias: "INCIDENCIAS"
    }[this.section];
    document.querySelector("#page-title").textContent = title;

    if (this.section === "inicio") return this.renderHome();
    if (this.section === "bitacora") return this.renderFleet();
    if (this.section === "calendario") return this.renderCalendar();
    if (this.section === "mantenimiento") return this.renderMaintenance();
    return this.renderIncidents();
  }

  renderHome() {
    const view = document.querySelector("#view");
    const summary = this.cache.dashboard;
    view.innerHTML = this.html`
      <section class="home-layout">
        <div class="intro">
          <h2>Selecciona una opcion para administrar la flota</h2>
          <p>Consulta disponibilidad, viajes programados, gasolina, mantenimiento e incidencias desde un solo panel.</p>
        </div>
        <div class="stats-grid">
          ${this.statCard("Vehiculos disponibles", summary.vehiculos.disponibles || 0, "Listos para viaje")}
          ${this.statCard("Viajes programados", summary.viajes.programados || 0, "Reservas activas")}
          ${this.statCard("Choferes disponibles", summary.choferes.disponibles || 0, "Personal activo")}
          ${this.statCard("Incidencias abiertas", summary.incidencias.abiertas || 0, "Requieren seguimiento")}
        </div>
        <div class="module-grid">
          ${this.moduleCard("bitacora", "BITACORA DE VEHICULOS", "Registro de mantenimiento, combustible y estado fisico.", "truck")}
          ${this.moduleCard("calendario", "CALENDARIO DE VIAJES", "Programacion, disponibilidad y solapamientos.", "calendar")}
          ${this.moduleCard("mantenimiento", "PROGRAMAR SERVICIO", "Cambio de aceite, frenos, llantas y revision general.", "tool")}
          ${this.moduleCard("incidencias", "CONTROL DE INCIDENCIAS", "Fallas reportadas, estado y atencion.", "alert")}
        </div>
      </section>
    `;
    document.querySelectorAll("[data-open-section]").forEach((button) => {
      button.addEventListener("click", () => {
        this.section = button.dataset.openSection;
        this.render();
      });
    });
  }

  statCard(title, value, detail) {
    return `<article class="stat-card"><span>${title}</span><strong>${value}</strong><p>${detail}</p></article>`;
  }

  moduleCard(section, title, detail, icon) {
    return this.html`
      <button class="module-card" data-open-section="${section}">
        <span class="line-icon ${icon}"></span>
        <strong>${title}</strong>
        <small>${detail}</small>
      </button>
    `;
  }

  renderFleet() {
    const view = document.querySelector("#view");
    view.innerHTML = this.html`
      <section class="split-layout">
        <div>
          <div class="section-head">
            <div>
              <h2>Disponibilidad y gasolina</h2>
              <p>Estado actual de cada vehiculo activo de la flota.</p>
            </div>
          </div>
          <div class="vehicle-grid">
            ${this.cache.vehicles.map((vehicle) => this.vehicleCard(vehicle)).join("")}
          </div>
        </div>
        <aside class="panel">
          <h3>Agregar vehiculo</h3>
          <form id="vehicle-form" class="form-stack">
            <label>Matricula<input name="matricula" placeholder="JLS-000-A" required></label>
            <label>Estado
              <select name="estadoVehiculo">
                <option value="1">Disponible</option>
                <option value="2">En viaje</option>
                <option value="3">Averiado</option>
              </select>
            </label>
            <label>Gasolina
              <select name="nivelGasolina">
                <option value="1">1/4</option>
                <option value="2">1/2</option>
                <option value="3">3/4</option>
                <option value="4">Lleno</option>
              </select>
            </label>
            <label>Capacidad de pasajeros<input name="capacidadPasajeros" type="number" min="1" required></label>
            <label>Kilometraje<input name="kilometraje" type="number" min="0" required></label>
            <label>Ultimo mantenimiento<input name="fechaUltimoMantenimiento" type="date"></label>
            <button class="solid" type="submit">Guardar vehiculo</button>
            <div class="message" id="vehicle-message"></div>
          </form>
        </aside>
      </section>
    `;
    document.querySelector("#vehicle-form").addEventListener("submit", (event) => this.submitForm(event, "/api/vehiculos", "vehicle-message"));
  }

  vehicleCard(vehicle) {
    const gasLevel = Number(vehicle.nivelGasolina);
    const gasWidth = `${gasLevel * 25}%`;
    return this.html`
      <article class="vehicle-card state-${vehicle.estadoVehiculo}">
        <div class="card-top">
          <strong>${vehicle.matricula}</strong>
          <span class="badge">${VEHICLE_STATES[vehicle.estadoVehiculo]}</span>
        </div>
        <dl>
          <div><dt>Pasajeros</dt><dd>${vehicle.capacidadPasajeros}</dd></div>
          <div><dt>Kilometraje</dt><dd>${Number(vehicle.kilometraje).toLocaleString("es-MX")} km</dd></div>
          <div><dt>Ultimo servicio</dt><dd>${this.formatDate(vehicle.fechaUltimoMantenimiento)}</dd></div>
          <div><dt>Incidencias</dt><dd>${vehicle.incidenciasAbiertas}</dd></div>
        </dl>
        <div class="fuel">
          <span>Gasolina ${GAS_STATES[gasLevel]}</span>
          <div><i style="width:${gasWidth}"></i></div>
        </div>
      </article>
    `;
  }

  renderCalendar() {
    const view = document.querySelector("#view");
    const eventsByDay = this.groupEventsByDay(this.cache.events);
    view.innerHTML = this.html`
      <section class="calendar-layout">
        <div class="calendar-card">
          <div class="calendar-grid weekday">
            ${["DOMINGO", "LUNES", "MARTES", "MIERCOLES", "JUEVES", "VIERNES", "SABADO"].map((day) => `<strong>${day}</strong>`).join("")}
          </div>
          <div class="calendar-grid">
            ${this.calendarCells(eventsByDay)}
          </div>
          <div class="legend">
            <span><i class="blue"></i> Viajes Programados</span>
            <span><i class="green"></i> Mantenimiento Preventivo</span>
          </div>
        </div>
        <aside class="action-column">
          <article class="action-card">
            <span class="line-icon truck"></span>
            <h3>Agregar Nuevo Viaje</h3>
            <p>Gestion de rutas, asignacion de choferes y cliente solicitante.</p>
          </article>
          ${this.tripForm()}
          <article class="action-card">
            <span class="line-icon tool"></span>
            <h3>Programar Servicio</h3>
            <p>Registro de bitacora tecnica y mantenimiento de flota.</p>
          </article>
        </aside>
      </section>
      <section class="panel table-panel">
        <h3>Viajes registrados</h3>
        ${this.tripRows()}
      </section>
    `;
    this.bindTripForm();
  }

  groupEventsByDay(events) {
    return events.reduce((map, event) => {
      const date = new Date(event.fecha);
      if (date.getMonth() !== this.month.getMonth() || date.getFullYear() !== this.month.getFullYear()) return map;
      const day = date.getDate();
      map[day] = map[day] || [];
      map[day].push(event);
      return map;
    }, {});
  }

  calendarCells(eventsByDay) {
    const year = this.month.getFullYear();
    const month = this.month.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(`<div class="day blank"></div>`);
    for (let day = 1; day <= daysInMonth; day += 1) {
      const events = eventsByDay[day] || [];
      cells.push(this.html`
        <div class="day ${events.length ? "has-event" : ""}">
          <strong>${String(day).padStart(2, "0")}</strong>
          ${events.slice(0, 2).map((event) => `
            <span class="event ${event.tipo === "viaje" ? "trip" : "service"}">
              ${event.tipo === "viaje" ? "Viaje" : "Servicio"}
            </span>
          `).join("")}
        </div>
      `);
    }
    return cells.join("");
  }

  tripForm() {
    return this.html`
      <form id="trip-form" class="mini-form">
        <label>Persona solicitante
          <select name="idUsuarioSolicita" required>
            ${this.option(this.cache.users, "idUsuario", (user) => `${user.numeroControl} - ${user.nombre} ${user.primerApellido}`)}
          </select>
        </label>
        <label>Vehiculo
          <select name="idVehiculo" required>
            ${this.option(this.cache.vehicles.filter((item) => item.estadoVehiculo !== 3), "idVehiculo", (vehicle) => `${vehicle.matricula} - ${VEHICLE_STATES[vehicle.estadoVehiculo]}`)}
          </select>
        </label>
        <label>Chofer
          <select name="idChofer" required>
            ${this.option(this.cache.drivers.filter((driver) => driver.disponibilidad === 1), "idChofer", (driver) => `${driver.nombreCompleto} - ${driver.noLicencia}`)}
          </select>
        </label>
        <label>Motivo<input name="motivo" maxlength="75" required></label>
        <label>Origen<input name="origen" value="Campus principal" maxlength="50" required></label>
        <label>Destino<input name="destino" maxlength="50" required></label>
        <label>Salida<input name="fechaSalida" type="datetime-local" required></label>
        <label>Llegada<input name="fechaLlegada" type="datetime-local" required></label>
        <label>Pasajeros<input name="cantidadPasajeros" type="number" min="1" required></label>
        <label>Distancia km<input id="distance-input" name="distanciaKm" type="number" min="0" step="0.1" value="0"></label>
        <label>Kilometraje salida<input name="kilometrajeSalida" type="number" min="0"></label>
        <div class="estimate" id="fuel-estimate">Gasolina estimada: 0 L</div>
        <button class="solid" type="submit">Programar viaje</button>
        <div class="message" id="trip-message"></div>
      </form>
    `;
  }

  bindTripForm() {
    const distance = document.querySelector("#distance-input");
    const estimate = document.querySelector("#fuel-estimate");
    distance.addEventListener("input", () => {
      const liters = (Number(distance.value || 0) * this.cache.dashboard.fuelLitersPerKm).toFixed(2);
      estimate.textContent = `Gasolina estimada: ${liters} L`;
    });
    document.querySelector("#trip-form").addEventListener("submit", (event) => this.submitForm(event, "/api/viajes", "trip-message"));
  }

  tripRows() {
    if (!this.cache.trips.length) return `<div class="empty">Aun no hay viajes registrados.</div>`;
    return this.cache.trips.map((trip) => this.html`
      <article class="row-card">
        <div>
          <strong>${trip.destino}</strong>
          <span>${trip.matricula} / ${trip.chofer}</span>
        </div>
        <div>${this.formatDateTime(trip.fechaSalida)} - ${this.formatDateTime(trip.fechaLlegada)}</div>
        <div>${trip.cantidadPasajeros} pasajeros</div>
        <div>${Number(trip.distanciaKm).toFixed(1)} km / ${Number(trip.gasolinaEstimadaLitros).toFixed(2)} L</div>
        <span class="badge blue">${TRIP_STATES[trip.estadoViaje]}</span>
      </article>
    `).join("");
  }

  renderMaintenance() {
    const view = document.querySelector("#view");
    view.innerHTML = this.html`
      <section class="split-layout">
        <div class="panel">
          <h3>Servicios programados</h3>
          ${this.cache.maintenance.map((item) => this.maintenanceCard(item)).join("") || `<div class="empty">No hay mantenimientos registrados.</div>`}
        </div>
        <aside class="panel">
          <h3>Programar mantenimiento</h3>
          <form id="maintenance-form" class="form-stack">
            <label>Vehiculo
              <select name="idVehiculo" required>
                ${this.option(this.cache.vehicles, "idVehiculo", (vehicle) => vehicle.matricula)}
              </select>
            </label>
            <label>Tipo
              <select name="tipoMantenimiento">
                <option value="1">Cambio de aceite</option>
                <option value="2">Frenos</option>
                <option value="3">Llantas</option>
                <option value="4">Revision general</option>
              </select>
            </label>
            <label>Descripcion<textarea name="descripcion" required></textarea></label>
            <label>Fecha programada<input name="fechaProgramada" type="date" required></label>
            <label>Estado
              <select name="estadoMantenimiento">
                <option value="1">Programado</option>
                <option value="2">En proceso</option>
                <option value="3">Completado</option>
              </select>
            </label>
            <label>Kilometraje servicio<input name="kilometrajeServicio" type="number" min="0" required></label>
            <label>Observaciones<textarea name="observaciones"></textarea></label>
            <button class="solid" type="submit">Guardar servicio</button>
            <div class="message" id="maintenance-message"></div>
          </form>
        </aside>
      </section>
    `;
    document.querySelector("#maintenance-form").addEventListener("submit", (event) => this.submitForm(event, "/api/mantenimientos", "maintenance-message"));
    document.querySelectorAll("[data-complete-maintenance]").forEach((button) => {
      button.addEventListener("click", async () => {
        await this.app.api.request(`/api/mantenimientos/${button.dataset.completeMaintenance}`, { method: "PATCH", body: "{}" });
        this.render();
      });
    });
  }

  maintenanceCard(item) {
    return this.html`
      <article class="row-card">
        <div>
          <strong>${item.matricula} - ${MAINTENANCE_TYPES[item.tipoMantenimiento]}</strong>
          <span>${item.descripcion}</span>
        </div>
        <div>${this.formatDate(item.fechaProgramada)}</div>
        <div>${Number(item.kilometrajeServicio).toLocaleString("es-MX")} km</div>
        <span class="badge green">${MAINTENANCE_STATES[item.estadoMantenimiento]}</span>
        ${item.estadoMantenimiento === 3 ? "" : `<button class="ghost" data-complete-maintenance="${item.idMantenimiento}">Marcar atendido</button>`}
      </article>
    `;
  }

  renderIncidents() {
    const view = document.querySelector("#view");
    view.innerHTML = this.html`
      <section class="split-layout">
        <div class="panel">
          <h3>Seguimiento de incidencias</h3>
          ${this.cache.incidents.map((item) => this.incidentCard(item)).join("") || `<div class="empty">No hay incidencias registradas.</div>`}
        </div>
        <aside class="panel">
          <h3>Reportar incidencia</h3>
          <form id="incident-form" class="form-stack">
            <label>Vehiculo
              <select name="idVehiculo" required>
                ${this.option(this.cache.vehicles, "idVehiculo", (vehicle) => vehicle.matricula)}
              </select>
            </label>
            <label>Viaje relacionado
              <select name="idViaje">
                <option value="">Sin viaje relacionado</option>
                ${this.option(this.cache.trips, "idViaje", (trip) => `#${trip.idViaje} - ${trip.destino}`)}
              </select>
            </label>
            <label>Descripcion<textarea name="descripcion" required></textarea></label>
            <label>Estado
              <select name="estadoIncidencia">
                <option value="1">Reportado</option>
                <option value="2">En proceso</option>
                <option value="3">Atendido</option>
              </select>
            </label>
            <button class="solid" type="submit">Guardar incidencia</button>
            <div class="message" id="incident-message"></div>
          </form>
        </aside>
      </section>
    `;
    document.querySelector("#incident-form").addEventListener("submit", (event) => this.submitForm(event, "/api/incidencias", "incident-message"));
    document.querySelectorAll("[data-incident-state]").forEach((button) => {
      button.addEventListener("click", async () => {
        await this.app.api.request(`/api/incidencias/${button.dataset.incidentId}`, {
          method: "PATCH",
          body: JSON.stringify({ estadoIncidencia: button.dataset.incidentState })
        });
        this.render();
      });
    });
  }

  incidentCard(item) {
    return this.html`
      <article class="row-card">
        <div>
          <strong>${item.matricula}</strong>
          <span>${item.descripcion}</span>
        </div>
        <div>${this.formatDateTime(item.fechaReporte)}</div>
        <span class="badge ${item.estadoIncidencia === 3 ? "green" : "red"}">${INCIDENT_STATES[item.estadoIncidencia]}</span>
        <div class="inline-actions">
          <button class="ghost" data-incident-id="${item.idIncidencia}" data-incident-state="2">En proceso</button>
          <button class="solid small" data-incident-id="${item.idIncidencia}" data-incident-state="3">Atendido</button>
        </div>
      </article>
    `;
  }

  async submitForm(event, path, messageId) {
    event.preventDefault();
    const form = event.target;
    const message = document.querySelector(`#${messageId}`);
    message.textContent = "";
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      await this.app.api.request(path, { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      await this.render();
    } catch (error) {
      message.textContent = error.message;
    }
  }
}

class App {
  constructor(root) {
    this.root = root;
    this.api = new ApiClient();
    this.user = null;
  }

  async start() {
    if (this.api.token) {
      try {
        const { user } = await this.api.me();
        this.user = user;
        this.renderDashboard();
        return;
      } catch {
        this.api.setToken("");
      }
    }
    new AuthView(this).render();
  }

  async login(payload) {
    const { token, user } = await this.api.login(payload);
    this.api.setToken(token);
    this.user = user;
    this.renderDashboard();
  }

  async logout() {
    try {
      await this.api.logout();
    } finally {
      this.api.setToken("");
      this.user = null;
      new AuthView(this).render();
    }
  }

  renderDashboard() {
    const dashboard = new DashboardView(this, this.user);
    dashboard.render().catch((error) => {
      this.root.innerHTML = `<main class="workspace-error"><div class="empty">${error.message}</div></main>`;
    });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new App(document.querySelector("#app")).start();
});
