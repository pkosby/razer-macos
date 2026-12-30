const AWAKE_CHECK_MS = 1000;
const DARK_CHECK_MS = 150; // short, so the lights are back with the first key

/**
 * Turns the keyboard lights off after a while without input and back on with the next one.
 */
export class IdleManager {
  constructor(razerApp) {
    this.razerApp = razerApp;
    this.timer = null;
  }

  start() {
    this.stop();
    const check = () => {
      let isDark = false;
      try {
        isDark = this.check();
      } catch (error) {
        console.error('Idle check failed', error);
      }
      this.timer = setTimeout(check, isDark ? DARK_CHECK_MS : AWAKE_CHECK_MS);
    };
    this.timer = setTimeout(check, AWAKE_CHECK_MS);
  }

  stop() {
    clearTimeout(this.timer);
  }

  /** Returns whether any device is dark. */
  check() {
    const { deviceManager, preferences } = this.razerApp;
    const devices = (deviceManager.activeRazerDevices || []).filter(device => device.canTurnLightsOff());
    if (devices.length === 0) {
      return false;
    }
    const idleSeconds = preferences.get('idleOff')
      ? deviceManager.addon.secondsSinceLastInput(preferences.get('idleMouse'))
      : 0;
    return devices.map(device => {
      // choosing an effect counts as input, or the new effect would not be visible
      const secondsSinceChange = (Date.now() - device.lastModeChange) / 1000;
      const shouldBeOff = Math.min(idleSeconds, secondsSinceChange) >= preferences.get('idleMinutes') * 60;
      if (shouldBeOff !== device.lightsOff) {
        device.setLightsOff(shouldBeOff);
      }
      return device.lightsOff;
    }).some(isDark => isDark);
  }
}
