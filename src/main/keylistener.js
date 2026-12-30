/**
 * Shares the single native key listener between all effects which need it.
 */
const listeners = new Set();

/** listener(keycode, isRepeat). Returns whether key presses can be seen. */
export function addKeyListener(addon, listener) {
  if (listeners.size === 0) {
    const started = addon.startKeyListener((keycode, isRepeat) => {
      listeners.forEach(notify => notify(keycode, isRepeat));
    });
    if (!started) {
      return false;
    }
  }
  listeners.add(listener);
  return true;
}

export function removeKeyListener(addon, listener) {
  if (listeners.delete(listener) && listeners.size === 0) {
    addon.stopKeyListener();
  }
}
