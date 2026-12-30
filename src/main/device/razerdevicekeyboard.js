import { RazerDevice } from './razerdevice';
import { RazerAnimationRipple } from '../animation/animationripple';
import { RazerAnimationWheel } from '../animation/animationwheel';
import { FeatureIdentifier } from '../feature/featureidentifier';
import { ensureAccessibilityPermission, explainAccessibilityPermission } from '../accessibilitypermission';

export class RazerDeviceKeyboard extends RazerDevice {
  constructor(addon, settingsManager, stateManager, razerProperties) {
    super(addon, settingsManager, stateManager, razerProperties);
    this.rippleAnimation = null;
    this.wheelAnimation = null;
    this.lastMatrix = null;
    this.lightsOff = false;
    this.lastModeChange = Date.now();
  }

  async init() {
    this.brightness = this.addon.KbdGetBrightness(this.internalId);
    return super.init();
  }

  getDefaultSettings() {
    return {
      customColor1: this.defaultColorSettings,
      customColor2: this.defaultColorSettings
    }
  }

  getSerializeIgnoredProperties() {
    return super.getSerializeIgnoredProperties().concat(['rippleAnimation', 'wheelAnimation', 'lastMatrix', 'lightsOff', 'lastModeChange']);
  }

  getState() {
    const deviceState = super.getState();
    deviceState['brightness'] = this.brightness;
    return deviceState;
  }

  resetToState(state) {
    super.resetToState(state);
    this.setBrightness(state.brightness);
  }

  destroy() {
    if(this.rippleAnimation != null) {
      this.rippleAnimation.destroy();
    }
    if(this.wheelAnimation != null) {
      this.wheelAnimation.destroy();
    }
    super.destroy();
  }

  setModeState(mode, modeArguments = null) {
    // color cycles change the color every few seconds, that is not a new choice
    if (mode !== 'staticNoStore' || this.activeMode !== 'staticNoStore') {
      this.lightsOff = false;
      this.lastModeChange = Date.now();
    }
    super.setModeState(mode, modeArguments);
  }

  getMatrixSize() {
    const feature = this.getFeature(FeatureIdentifier.RIPPLE) || this.getFeature(FeatureIdentifier.WHEEL);
    const { rows, cols } = (feature && feature.configuration) || {};
    return rows > 0 && cols > 0 ? { rows, cols } : null;
  }

  canTurnLightsOff() {
    return this.activeMode !== null && this.getMatrixSize() !== null;
  }

  /**
   * Off shows black without storing anything on the keyboard. Effects run by the
   * app go on in the background, effects run by the keyboard are set again.
   */
  setLightsOff(lightsOff) {
    this.lightsOff = lightsOff;
    this.lastMatrix = null;
    const isAnimated = this.activeMode === 'ripple' || this.activeMode === 'wheel';
    if (lightsOff) {
      const { rows, cols } = this.getMatrixSize();
      this.showMatrix(Array(rows).fill(Array(cols).fill([0, 0, 0])));
    } else if (!isAnimated) {
      this.stateManager.reapplyMode(this);
    }
  }

  setModeNone() {
    super.setModeNone();
    this.stopAnimations();
    this.addon.kbdSetModeNone(this.internalId)
  }

  setModeStaticNoStore(color) {
    super.setModeStaticNoStore(color);
    this.stopAnimations();
    if (this.lightsOff) {
      return; // the current color is set once the lights are back on
    }
    this.addon.kbdSetModeStaticNoStore(this.internalId, new Uint8Array(color));
  }

  setModeStatic(color) {
    super.setModeStatic(color);
    this.stopAnimations();
    this.addon.kbdSetModeStatic(this.internalId, new Uint8Array(color));
  }

  setSpectrum() {
    super.setSpectrum();
    this.stopAnimations();
    this.addon.kbdSetModeSpectrum(this.internalId);
  }

  setBreathe(color) {
    super.setBreathe(color);
    this.stopAnimations();
    this.addon.kbdSetModeBreathe(this.internalId, new Uint8Array(color));
  }

  //device specific
  setWaveExtended(directionSpeed) {
    this.setModeState('waveExtended', directionSpeed);
    this.stopAnimations();
    this.addon.kbdSetModeWave(this.internalId, directionSpeed);
  }
  setReactive(colorMode) {
    this.setModeState('reactive', colorMode);
    this.stopAnimations();
    this.addon.kbdSetModeReactive(this.internalId, new Uint8Array(colorMode));
  }
  setStarlight(mode) {
    this.setModeState('starlight', mode);
    this.stopAnimations();
    this.addon.kbdSetModeStarlight(this.internalId, new Uint8Array(mode));
  }

  getBrightness() {
    return this.brightness;
  }
  setBrightness(brightness) {
    this.brightness = brightness;
    this.addon.KbdSetBrightness(this.internalId, brightness);
  }

  stopAnimations() {
    this.lastMatrix = null;
    if(this.rippleAnimation != null) {
      this.rippleAnimation.stop();
    }
    if(this.wheelAnimation != null) {
      this.wheelAnimation.stop();
    }
  }

  setRippleEffect(featureConfiguration, color, backgroundColor) {
    if (!ensureAccessibilityPermission('Ripple')) {
      return;
    }
    this.setModeState('ripple', [featureConfiguration, color, backgroundColor]);
    this.stopAnimations();
    this.rippleAnimation = new RazerAnimationRipple(this, featureConfiguration, color, backgroundColor);
    if (!this.rippleAnimation.start()) {
      explainAccessibilityPermission('Ripple');
    }
  }

  setWheelEffect(featureConfiguration, speed) {
    this.setModeState('wheel', [featureConfiguration, speed]);
    this.stopAnimations();
    this.wheelAnimation = new RazerAnimationWheel(this, featureConfiguration, speed);
    this.wheelAnimation.start();
  }

  setCustomFrame(frame) {
    return this.addon.kbdSetCustomFrame(this.internalId, new Uint8Array(frame));
  }
  setModeCustom() {
    return this.addon.kbdSetModeCustom(this.internalId);
  }

  /**
   * Show a rows x cols matrix of [r, g, b], skipping it when nothing changed.
   * Stops the running effect on the first USB error, so it never keeps
   * retrying against a keyboard that stopped answering.
   */
  showMatrix(matrix) {
    if (this.lightsOff) {
      matrix = matrix.map(row => row.map(() => [0, 0, 0]));
    }
    const serializedMatrix = JSON.stringify(matrix);
    if (serializedMatrix === this.lastMatrix) {
      return;
    }
    const sent = matrix.every((row, index) => this.setCustomFrame([index, 0, row.length - 1, ...row.flat()]))
      && this.setModeCustom();
    if (!sent) {
      console.error('USB error while sending colors, effect stopped');
      this.stopAnimations();
      return;
    }
    this.lastMatrix = serializedMatrix;
  }
}