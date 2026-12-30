/**
 * Opens the devices again when they are plugged in, and after sleep.
 */
export class Reconnector {
  constructor(razerApp, onReconnected) {
    this.razerApp = razerApp;
    this.onReconnected = onReconnected;
    this.connectedProducts = new Map(); // product id -> whether it was last seen plugged in
    this.timer = null;
  }

  start() {
    this.razerApp.deviceManager.addon.startDeviceWatcher((productId, isAttached) => {
      this.connectedProducts.set(productId, isAttached);
      if (this.razerApp.preferences.get('reconnect')) {
        this.schedule();
      }
    });
  }

  stop() {
    clearTimeout(this.timer);
    this.razerApp.deviceManager.addon.stopDeviceWatcher();
  }

  /**
   * Hubs announce their devices one by one, so wait until nothing changed for a moment.
   */
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.reconnect().catch(console.error);
    }, this.razerApp.preferences.get('reconnectDelay') * 1000);
  }

  async reconnect() {
    const { deviceManager, preferences } = this.razerApp;
    const openProducts = () => (deviceManager.activeRazerDevices || []).map(device => device.productId);
    const expected = new Set(openProducts());
    this.connectedProducts.forEach((isConnected, productId) => {
      if (isConnected && deviceManager.isSupported(productId)) {
        expected.add(productId);
      } else {
        expected.delete(productId);
      }
    });

    for (let attempt = 1; attempt <= preferences.get('reconnectAttempts'); attempt++) {
      if (attempt > 1) {
        await new Promise(resolve => setTimeout(resolve, preferences.get('reconnectDelay') * 1000));
      }
      await deviceManager.waitUntilRefreshable();
      await this.razerApp.refresh(false);
      if ([...expected].every(productId => openProducts().includes(productId))) {
        break;
      }
    }
    this.onReconnected();
  }
}
