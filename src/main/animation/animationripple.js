import tinycolor from 'tinycolor2';
import { RazerDeviceAnimation } from './animation';
import { addKeyListener, removeKeyListener } from '../keylistener';

export const RANDOM_COLOR = 'random';

// macOS virtual key code -> [row, column]. Media keys start at 0x1000 (see systemevents.cc).
const KEY_MAPPING = {
  53: [0, 1], 122: [0, 3], 120: [0, 4], 99: [0, 5], 118: [0, 6], 96: [0, 7], 97: [0, 8],
  98: [0, 9], 100: [0, 10], 101: [0, 11], 109: [0, 12], 103: [0, 13], 111: [0, 14], 105: [0, 15],
  107: [0, 16], 113: [0, 17], 4112: [0, 19], 4103: [0, 21],
  50: [1, 1], 18: [1, 2], 19: [1, 3], 20: [1, 4], 21: [1, 5], 23: [1, 6], 22: [1, 7],
  26: [1, 8], 28: [1, 9], 25: [1, 10], 29: [1, 11], 27: [1, 12], 24: [1, 13], 51: [1, 14],
  114: [1, 15], 115: [1, 16], 116: [1, 17], 71: [1, 18], 75: [1, 19], 67: [1, 20], 78: [1, 21],
  48: [2, 1], 12: [2, 2], 13: [2, 3], 14: [2, 4], 15: [2, 5], 17: [2, 6], 16: [2, 7],
  32: [2, 8], 34: [2, 9], 31: [2, 10], 35: [2, 11], 33: [2, 12], 30: [2, 13], 42: [2, 14],
  117: [2, 15], 119: [2, 16], 121: [2, 17], 89: [2, 18], 91: [2, 19], 92: [2, 20], 69: [2, 21],
  57: [3, 1], 0: [3, 2], 1: [3, 3], 2: [3, 4], 3: [3, 5], 5: [3, 6], 4: [3, 7],
  38: [3, 8], 40: [3, 9], 37: [3, 10], 41: [3, 11], 39: [3, 12], 36: [3, 14], 86: [3, 18],
  87: [3, 19], 88: [3, 20],
  56: [4, 1], 10: [4, 2], 6: [4, 3], 7: [4, 4], 8: [4, 5], 9: [4, 6], 11: [4, 7],
  45: [4, 8], 46: [4, 9], 43: [4, 10], 47: [4, 11], 44: [4, 12], 60: [4, 14], 126: [4, 16],
  83: [4, 18], 84: [4, 19], 85: [4, 20], 76: [4, 21],
  59: [5, 1], 55: [5, 2], 58: [5, 3], 49: [5, 7], 61: [5, 11], 63: [5, 13], 110: [5, 13],
  62: [5, 14], 123: [5, 15], 125: [5, 16], 124: [5, 17], 82: [5, 19], 65: [5, 20],
};

export class RazerAnimationRipple extends RazerDeviceAnimation {

  constructor(device, featureConfiguration, color, backgroundColor) {
    super();
    this.device = device;
    this.preferences = device.settingsManager.preferences;
    this.nRows = featureConfiguration.rows;
    this.nCols = featureConfiguration.cols;
    this.color = color;
    this.backgroundColor = backgroundColor != null ? backgroundColor : [0, 0, 0];
    this.ripples = [];
    this.timer = null;
    this.keyListener = (keycode, isRepeat) => this.onKey(keycode, isRepeat);
  }

  /** Returns whether key presses can be seen. */
  start() {
    if (!addKeyListener(this.device.addon, this.keyListener)) {
      return false;
    }
    const showFrame = () => {
      this.timer = setTimeout(showFrame, 1000 / this.preferences.get('effectFps'));
      this.device.showMatrix(this.getFrame(Date.now()));
    };
    showFrame();
    return true;
  }

  onKey(keycode, isRepeat) {
    if (!(keycode in KEY_MAPPING) || (isRepeat && !this.preferences.get('rippleRepeat'))) {
      return;
    }
    const [row, col] = KEY_MAPPING[keycode];
    const color = this.color === RANDOM_COLOR
      ? Object.values(tinycolor({ h: Math.random() * 360, s: 1, v: 1 }).toRgb()).slice(0, 3)
      : this.color;
    this.ripples.push({ row, col, color, startTime: Date.now() });
  }

  getFrame(now) {
    const speed = this.preferences.get('rippleSpeed');
    const width = this.preferences.get('rippleWidth');
    const duration = this.preferences.get('rippleDuration');
    const fade = this.preferences.get('rippleFade') / 100;

    this.ripples = this.ripples.filter(ripple => now - ripple.startTime < duration * 1000);
    const waves = this.ripples.map(ripple => {
      const age = (now - ripple.startTime) / 1000;
      return { ...ripple, radius: age * speed, life: 1 - age / duration };
    });

    return Array.from({ length: this.nRows }, (_, row) => Array.from({ length: this.nCols }, (__, col) => {
      let strength = 0;
      let color = this.backgroundColor;
      waves.forEach(wave => {
        const behindFront = wave.radius - Math.hypot(wave.row - row, wave.col - col);
        if (behindFront < 0 || behindFront > width) {
          return;
        }
        const waveStrength = 1 - fade * (1 - wave.life * (1 - behindFront / width));
        if (waveStrength > strength) {
          strength = waveStrength;
          color = wave.color;
        }
      });
      return this.backgroundColor.map((background, i) => Math.round(background + (color[i] - background) * strength));
    }));
  }

  stop() {
    clearTimeout(this.timer);
    removeKeyListener(this.device.addon, this.keyListener);
  }

  destroy() {
    this.stop();
  }
}
