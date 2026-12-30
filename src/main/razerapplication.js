import { RazerDeviceManager } from './razerdevicemanager';
import { SettingsManager } from './settingsmanager';
import { RazerAnimationCycleSpectrum } from './animation/animationcyclespectrum';
import { RazerAnimationCycleCustom } from './animation/animationcyclecustom';
import { StateManager } from './statemanager';
import { IdleManager } from './idlemanager';

/**
 * Main application
 * DeviceManager: Queries all the devices and sets up their features
 * SettingsManager: Used to save settings for the application / devices
 *
 * Animations: Animations which are run on all devices in parallel are held here as well.
 * @constructor
 */
export class RazerApplication {
  constructor() {
    this.settingsManager = new SettingsManager();
    this.preferences = this.settingsManager.preferences;
    this.stateManager = new StateManager(this.settingsManager);
    this.deviceManager = new RazerDeviceManager(this.settingsManager, this.stateManager);
    this.spectrumAnimation = null;
    this.cycleAnimation = null;
    this.pendingRefresh = null;
    this.lastDeviceStates = null;
    this.seenProducts = new Set();
    this.idleManager = new IdleManager(this);
  }

  /**
   * Refreshes never overlap: opening the devices twice would lose the first handles.
   */
  refresh(withOnStartState = true) {
    if (this.pendingRefresh === null) {
      this.pendingRefresh = this.refreshDevices(withOnStartState).finally(() => {
        this.pendingRefresh = null;
      });
    }
    return this.pendingRefresh;
  }

  async refreshDevices(withOnStartState) {
    await this.preferences.load();
    if (this.lastDeviceStates === null) {
      const lastModes = await this.stateManager.loadLastModes();
      this.lastDeviceStates = new Map(Object.entries(lastModes).map(([productId, state]) => [Number(productId), state]));
    }
    this.rememberDeviceStates();
    this.stopAnimations();
    return this.deviceManager.refreshRazerDevices().then(() => {
      const spectrumPromise = new RazerAnimationCycleSpectrum(this).init().then(animation => {
        this.spectrumAnimation = animation;
      });
      const cyclePromise = new RazerAnimationCycleCustom(this).init().then(animation => {
        this.cycleAnimation = animation;
      });
      const resetAll = this.stateManager.init(this.deviceManager.activeRazerDevices, withOnStartState);
      return Promise.all([spectrumPromise, cyclePromise, resetAll]).then(() => {
        this.restoreDeviceStates();
        return true;
      });
    });
  }

  rememberDeviceStates() {
    (this.deviceManager.activeRazerDevices || []).forEach(device => {
      if (device.activeMode !== null) {
        this.lastDeviceStates.set(device.productId, device.getState());
      }
    });
  }

  /**
   * Reopened devices start without a mode. Give them back the one they had,
   * unless a saved state has just been applied.
   */
  restoreDeviceStates() {
    this.deviceManager.activeRazerDevices.forEach(device => {
      if (device.activeMode === null && !this.seenProducts.has(device.productId)) {
        this.stateManager.applyStartStateTo(device);
      }
      this.seenProducts.add(device.productId);
      const lastState = this.lastDeviceStates.get(device.productId);
      if (device.activeMode === null && lastState) {
        this.stateManager.resetStateFor(device, lastState);
      }
    });
  }

  destroy() {
    this.idleManager.stop();
    this.deviceManager.destroy();
  }

  stopAnimations() {
    if (this.cycleAnimation !== null) {
      this.cycleAnimation.stop();
    }
    if (this.spectrumAnimation !== null) {
      this.spectrumAnimation.stop();
    }
  }
}