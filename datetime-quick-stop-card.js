/*
 * datetime-quick-stop-card
 * Sets an input_datetime helper to "now + N hours" with one tap,
 * and (optionally) turns on an automation that does the actual stopping.
 *
 * Example:
 *   type: custom:datetime-quick-stop-card
 *   entity: input_datetime.living_room_ac_stop_time
 *   automation: automation.living_room_ac_stop      # optional
 *   name: Stop In
 *   durations: [30m, 1h, 2h, 3h]
 *   color: "#0A84FF"
 *   icon: mdi:clock-end
 *   show_target: true
 */

const VERSION = "0.3.0-beta";

const pad = (n) => String(n).padStart(2, "0");

/* ====================================================================
 * Card
 * ==================================================================== */

class DatetimeQuickStopCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._built = false;
    this._busy = null;
  }

  setConfig(config) {
    if (!config.entity || !config.entity.startsWith("input_datetime.")) {
      throw new Error("Set `entity` to an input_datetime helper");
    }
    if (config.automation && !config.automation.startsWith("automation.")) {
      throw new Error("`automation` must be an automation entity");
    }
    this._config = {
      name: "Stop In",
      durations: ["30m", "1h", "2h", "3h"],
      icon: "mdi:clock-end",
      color: "#0A84FF",
      show_target: true,
      ...config,
    };
    // `hours: [1,2,3]` from v1.0.0 still works
    const raw = config.durations || (config.hours ? config.hours.map((h) => `${h}h`) : this._config.durations);
    this._config.durations = raw.map((d) => this._parseDuration(d)).filter((d) => d.minutes > 0);
    this._built = false;
    if (this._hass) this._render();
  }

  // Accepts 30 (minutes), "30m", "1h", "1h30m", "1.5h"
  _parseDuration(d) {
    let minutes = 0;
    if (typeof d === "number") minutes = d;
    else {
      const str = String(d).trim().toLowerCase();
      const h = str.match(/([\d.]+)\s*h/);
      const m = str.match(/([\d.]+)\s*m/);
      if (h) minutes += parseFloat(h[1]) * 60;
      if (m) minutes += parseFloat(m[1]);
      if (!h && !m) minutes = parseFloat(str) || 0;
    }
    minutes = Math.round(minutes);
    const label = minutes % 60 === 0 ? `${minutes / 60}h` : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${pad(minutes % 60)}`;
    return { minutes, label };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) this._render();
    else this._update();
  }

  getCardSize() {
    return 1;
  }

  static getStubConfig(hass) {
    const first = (domain) => Object.keys(hass?.states || {}).find((e) => e.startsWith(`${domain}.`));
    return {
      entity: first("input_datetime") || "input_datetime.living_room_ac_stop_time",
      durations: ["30m", "1h", "2h", "3h"],
    };
  }

  static getConfigElement() {
    return document.createElement("datetime-quick-stop-card-editor");
  }

  /* ---------- helpers ---------- */

  _targetDate() {
    const st = this._hass?.states[this._config.entity];
    if (!st || st.state === "unknown" || st.state === "unavailable") return null;
    const a = st.attributes;
    if (a.has_date && a.has_time) {
      return new Date(`${st.state.replace(" ", "T")}`);
    }
    if (a.has_time) {
      const [h, m, s] = st.state.split(":").map(Number);
      const d = new Date();
      d.setHours(h, m, s || 0, 0);
      return d;
    }
    return null;
  }

  // If an automation is attached, the stop is only "scheduled" while it is on
  _automationOn() {
    const id = this._config.automation;
    if (!id) return true;
    return this._hass?.states[id]?.state === "on";
  }

  async _setIn(minutes) {
    const st = this._hass.states[this._config.entity];
    if (!st) return;
    const a = st.attributes;
    const d = new Date(Date.now() + minutes * 60 * 1000);
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const data = { entity_id: this._config.entity };
    if (a.has_date && a.has_time) data.datetime = `${date} ${time}`;
    else if (a.has_time) data.time = time;
    else data.date = date;

    this._busy = minutes;
    this._update();
    try {
      // 1) set the target time first...
      await this._hass.callService("input_datetime", "set_datetime", data);
      // 2) ...then arm the automation that will stop the AC
      if (this._config.automation) {
        await this._hass.callService("automation", "turn_on", {
          entity_id: this._config.automation,
        });
      }
    } finally {
      this._busy = null;
      this._update();
    }
  }

  _isActive(minutes) {
    const t = this._targetDate();
    if (!t || !this._automationOn()) return false;
    const remaining = t.getTime() - Date.now();
    return remaining > 0 && Math.abs(remaining - minutes * 60 * 1000) < 60 * 1000;
  }

  _subtitle() {
    if (!this._config.show_target) return "";
    const t = this._targetDate();
    if (!t) return "";
    const remaining = t.getTime() - Date.now();
    if (remaining <= 0 || !this._automationOn()) return "Not scheduled";
    const mins = Math.round(remaining / 60000);
    const left = mins >= 60 ? `${Math.floor(mins / 60)}h ${pad(mins % 60)}m` : `${mins}m`;
    return `Off at ${pad(t.getHours())}:${pad(t.getMinutes())} · ${left} left`;
  }

  /* ---------- rendering ---------- */

  _render() {
    const c = this._config;
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card {
          position: relative;
          overflow: hidden;
          border: none;
          min-height: 56px;
          display: flex;
          align-items: center;
          padding: 4px 12px 4px 0;
          box-sizing: border-box;
        }
        .icon {
          position: absolute;
          left: -9px;
          top: 50%;
          transform: translateY(-50%);
          width: 65px;
          height: 65px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: ${c.color};
          background: color-mix(in srgb, ${c.color} 20%, transparent);
          --mdc-icon-size: 40px;
        }
        .header {
          margin-left: 3.5rem;
          flex: 1 1 auto;
          min-width: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
          padding-left: 14px;
        }
        .name {
          font-size: 14px;
          font-weight: 500;
          color: var(--primary-text-color);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sub {
          font-size: 11px;
          color: var(--secondary-text-color);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sub:empty { display: none; }
        .controls {
          flex: none;
          margin-left: auto;
          display: flex;
          gap: 6px;
        }
        button {
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          min-width: 40px;
          height: 34px;
          padding: 0 10px;
          border-radius: 17px;
          border: 1px solid color-mix(in srgb, var(--primary-text-color) 14%, transparent);
          background: transparent;
          color: var(--primary-text-color);
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.1s;
        }
        button:hover {
          border-color: ${c.color};
          color: ${c.color};
        }
        button:active { transform: scale(0.94); }
        button:focus-visible { outline: 2px solid ${c.color}; outline-offset: 2px; }
        button.active {
          background: color-mix(in srgb, ${c.color} 22%, transparent);
          border-color: ${c.color};
          color: ${c.color};
        }
        button.busy { opacity: 0.55; }
      </style>
      <ha-card>
        <div class="icon"><ha-icon icon="${c.icon}"></ha-icon></div>
        <div class="header">
          <div class="name"></div>
          <div class="sub"></div>
        </div>
        <div class="controls"></div>
      </ha-card>
    `;

    this.shadowRoot.querySelector(".name").textContent = c.name;
    const controls = this.shadowRoot.querySelector(".controls");
    c.durations.forEach((d) => {
      const b = document.createElement("button");
      b.dataset.min = d.minutes;
      b.textContent = d.label;
      b.addEventListener("click", () => this._setIn(d.minutes));
      controls.appendChild(b);
    });

    this._built = true;
    this._update();
    clearInterval(this._timer);
    this._timer = setInterval(() => this._update(), 30000);
  }

  _update() {
    if (!this._built || !this._hass) return;
    this.shadowRoot.querySelector(".sub").textContent = this._subtitle();
    this.shadowRoot.querySelectorAll("button").forEach((b) => {
      const m = Number(b.dataset.min);
      b.classList.toggle("active", this._isActive(m));
      b.classList.toggle("busy", this._busy === m);
    });
  }

  disconnectedCallback() {
    clearInterval(this._timer);
  }

  connectedCallback() {
    if (this._built) {
      clearInterval(this._timer);
      this._timer = setInterval(() => this._update(), 30000);
    }
  }
}

customElements.define("datetime-quick-stop-card", DatetimeQuickStopCard);

/* ====================================================================
 * Visual editor
 * ==================================================================== */

class DatetimeQuickStopCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    // Keep what the user is typing in the durations box unless the config
    // was changed from somewhere else (e.g. the YAML editor).
    const fromConfig = this._durationsFromConfig(config);
    if (this._durText === undefined || !this._sameList(this._splitDurations(this._durText), fromConfig)) {
      this._durText = fromConfig.join(", ");
    }
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _durationsFromConfig(config) {
    if (Array.isArray(config.durations)) return config.durations.map(String);
    if (Array.isArray(config.hours)) return config.hours.map((h) => `${h}h`);
    return ["30m", "1h", "2h", "3h"];
  }

  _splitDurations(text) {
    return String(text || "")
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  _sameList(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  _schema() {
    return [
      { name: "entity", required: true, selector: { entity: { domain: "input_datetime" } } },
      { name: "automation", selector: { entity: { domain: "automation" } } },
      { name: "name", selector: { text: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "icon", selector: { icon: {} } },
          { name: "color", selector: { text: { type: "color" } } },
        ],
      },
      { name: "durations", selector: { text: {} } },
      { name: "show_target", selector: { boolean: {} } },
    ];
  }

  _labels = {
    entity: "Stop-time helper (input_datetime)",
    automation: "Automation to arm (optional)",
    name: "Name",
    icon: "Icon",
    color: "Accent colour",
    durations: "Durations",
    show_target: "Show target time and time left",
  };

  _helpers = {
    entity: "The helper that receives \"now + duration\".",
    automation: "Turned on after a duration is picked. It should turn itself off once it has run.",
    durations: "Comma separated, e.g. 30m, 1h, 1h30m, 2h",
  };

  _render() {
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => this._labels[s.name] || s.name;
      this._form.computeHelper = (s) => this._helpers[s.name];
      this._form.addEventListener("value-changed", (ev) => this._changed(ev));
      this.appendChild(this._form);
    }
    const c = this._config || {};
    this._form.hass = this._hass;
    this._form.schema = this._schema();
    this._form.data = {
      entity: c.entity || "",
      automation: c.automation || "",
      name: c.name ?? "Stop In",
      icon: c.icon ?? "mdi:clock-end",
      color: c.color ?? "#0A84FF",
      durations: this._durText,
      show_target: c.show_target ?? true,
    };
  }

  _changed(ev) {
    ev.stopPropagation();
    const v = ev.detail.value;
    const config = { ...this._config };

    // simple fields
    for (const key of ["entity", "name", "icon", "color", "show_target"]) {
      if (v[key] === undefined || v[key] === "") delete config[key];
      else config[key] = v[key];
    }

    // optional automation: remove the key when cleared
    if (v.automation) config.automation = v.automation;
    else delete config.automation;

    // durations: text -> array (and drop the legacy `hours` key)
    this._durText = v.durations ?? "";
    const list = this._splitDurations(this._durText);
    if (list.length) {
      config.durations = list;
      delete config.hours;
    } else {
      delete config.durations;
    }

    this._config = config;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true })
    );
  }
}

customElements.define("datetime-quick-stop-card-editor", DatetimeQuickStopCardEditor);

/* ====================================================================
 * Registration
 * ==================================================================== */

window.customCards = window.customCards || [];
window.customCards.push({
  type: "datetime-quick-stop-card",
  name: "Datetime Quick Stop Card",
  description: `One-tap buttons that set an input_datetime to now + a duration and arm an automation (v${VERSION})`,
  preview: true,
});

console.info(
  `%c DATETIME-QUICK-STOP-CARD %c v${VERSION} `,
  "color:#fff;background:#0A84FF;font-weight:700;border-radius:3px 0 0 3px;padding:2px 4px",
  "color:#0A84FF;background:#222;font-weight:700;border-radius:0 3px 3px 0;padding:2px 4px"
);
