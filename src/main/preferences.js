/**
 * Every preference of the application. The preferences window is built from
 * this list, so adding an entry here is enough to make it configurable.
 */
export const PREFERENCES = [
  {
    section: 'Ripple',
    items: [
      { key: 'rippleSpeed', label: 'Speed', type: 'number', min: 5, max: 60, step: 1, unit: ' keys/s', default: 20 },
      { key: 'rippleWidth', label: 'Width', type: 'number', min: 1, max: 10, step: 0.5, unit: ' keys', default: 3 },
      { key: 'rippleDuration', label: 'Duration', type: 'number', min: 0.2, max: 3, step: 0.1, unit: ' s', default: 1 },
      { key: 'rippleFade', label: 'Fade out', type: 'number', min: 0, max: 100, step: 5, unit: '%', default: 100,
        help: 'How much the wave fades behind its front and as it gets older. 0% is a solid ring.' },
      { key: 'rippleRepeat', label: 'Repeat while a key is held', type: 'boolean', default: false },
      { key: 'effectFps', label: 'Smoothness', type: 'number', min: 5, max: 20, step: 1, unit: ' fps', default: 20,
        help: 'Also used by Wheel. Lower values send less data to the keyboard.' },
    ],
  },
  {
    section: 'Turn off when idle',
    items: [
      { key: 'idleOff', label: 'Turn the keyboard lights off when idle', type: 'boolean', default: true },
      { key: 'idleMinutes', label: 'After', type: 'number', min: 1, max: 60, step: 1, unit: ' min', default: 5, enabledBy: 'idleOff' },
      { key: 'idleMouse', label: 'Mouse and trackpad keep the lights on', type: 'boolean', default: true, enabledBy: 'idleOff' },
    ],
  },
  {
    section: 'Reconnect',
    items: [
      { key: 'reconnect', label: 'Reconnect automatically', type: 'boolean', default: true,
        help: 'Restores the effect when a device is plugged in again and after sleep.' },
      { key: 'reconnectDelay', label: 'Wait before connecting', type: 'number', min: 0.5, max: 10, step: 0.5, unit: ' s', default: 2, enabledBy: 'reconnect' },
      { key: 'reconnectAttempts', label: 'Attempts', type: 'number', min: 1, max: 10, step: 1, unit: '', default: 3, enabledBy: 'reconnect' },
    ],
  },
];

const ITEMS = PREFERENCES.flatMap(section => section.items);

export function getDefaultPreferences() {
  return Object.fromEntries(ITEMS.map(item => [item.key, item.default]));
}

function isValid(item, value) {
  return item.type === 'boolean' ? typeof value === 'boolean' : Number.isFinite(value);
}

/**
 * Complete preferences: unknown keys are dropped, invalid values replaced
 * by the default and numbers kept within their limits.
 */
export function sanitizePreferences(values) {
  return Object.fromEntries(ITEMS.map(item => {
    const value = (values || {})[item.key];
    if (!isValid(item, value)) {
      return [item.key, item.default];
    }
    return [item.key, item.type === 'number' ? Math.min(item.max, Math.max(item.min, value)) : value];
  }));
}

export class Preferences {
  constructor(settingsManager) {
    this.settingsManager = settingsManager;
    this.settingsKey = 'preferences';
    this.values = getDefaultPreferences();
    this.saving = Promise.resolve();
  }

  async load() {
    await this.saving;
    let saved = null;
    try {
      if (await this.settingsManager.hasKey(this.settingsKey)) {
        saved = await this.settingsManager.getKey(this.settingsKey);
      }
    } catch (error) {
      console.error('Could not read the preferences, using defaults', error);
    }
    this.values = sanitizePreferences(saved);
  }

  get(key) {
    return this.values[key];
  }

  async update(values) {
    this.values = sanitizePreferences({ ...this.values, ...values });
    // one after another, so dragging a slider ends with its last value
    this.saving = this.saving
      .then(() => this.settingsManager.setKey(this.settingsKey, this.values))
      .catch(error => console.error('Could not save the preferences', error));
    return this.saving;
  }
}
