/*
 * datetime-quick-stop-card
 * Sets an input_datetime helper to "now + N hours" with one tap.
 *
 * Example:
 *   type: custom:datetime-quick-stop-card
 *   entity: input_datetime.living_room_ac_stop_time
 *   name: Stop In
 *   durations: [30m, 1h, 2h, 3h]
 *   color: "#0A84FF"
 *   icon: mdi:clock-end
 */

const VERSION = "0.2.0-beta";

const pad = (n) => String(n).padStart(2, "0");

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

  static getStubConfig() {
    return { entity: "input_datetime.living_room_ac_stop_time", durations: ["30m", "1h", "2h", "3h"] };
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
      await this._hass.callService("input_datetime", "set_datetime", data);
    } finally {
      this._busy = null;
      this._update();
    }
  }

  _isActive(minutes) {
    const t = this._targetDate();
    if (!t) return false;
    const remaining = t.getTime() - Date.now();
    return remaining > 0 && Math.abs(remaining - minutes * 60 * 1000) < 60 * 1000;
  }

  _subtitle() {
    if (!this._config.show_target) return "";
    const t = this._targetDate();
    if (!t) return "";
    const remaining = t.getTime() - Date.now();
    if (remaining <= 0) return "Not scheduled";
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

window.customCards = window.customCards || [];
window.customCards.push({
  type: "datetime-quick-stop-card",
  name: "Datetime Quick Stop Card",
  description: `One-tap buttons that set an input_datetime to now + a duration (v${VERSION})`,
});

console.info(
  `%c DATETIME-QUICK-STOP-CARD %c v${VERSION} `,
  "color:#fff;background:#0A84FF;font-weight:700;border-radius:3px 0 0 3px;padding:2px 4px",
  "color:#0A84FF;background:#222;font-weight:700;border-radius:0 3px 3px 0;padding:2px 4px"
);
