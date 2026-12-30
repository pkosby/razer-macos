import { Preferences } from './preferences';

const storage = require('electron-json-storage');

export class SettingsManager {
  constructor() {
    this.preferences = new Preferences(this);
  }

  async getSettingsFor(device) {
    try {
      if (await this.hasKey(device.getSettingsKey())) {
        return await this.getKey(device.getSettingsKey());
      }
    } catch (error) {
      console.error('Could not read device settings, using defaults', error);
    }
    return device.getDefaultSettings();
  }

  async saveSettingsFor(device) {
    return this.setKey(device.getSettingsKey(), device.settings);
  }

  async hasKey(key) {
    return new Promise((res, rej) => {
      storage.has(key, (error, hasKey) => {
        if (error) {
          rej(error);
        }
        res(hasKey);
      });
    });
  }

  async setKey(key, value) {
    return new Promise((res, rej) => {
      storage.set(key, value, (err) => {
        if (err) {
          rej(err);
        }
        res();
      });
    });
  }

  async getKey(key) {
    return new Promise((res, rej) => {
      storage.get(key, (err, data) => {
        if (err) {
          rej(err);
        }
        res(data);
      });
    });
  }

  async clearAll() {
    return new Promise((res, rej) => {
      storage.clear((err) => {
        if (err) {
          rej(err);
        }
        res();
      });
    });
  }
}