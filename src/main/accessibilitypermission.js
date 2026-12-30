import { dialog, shell, systemPreferences } from 'electron';

const ACCESSIBILITY_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';

let warningOpen = false;

/**
 * Effects reacting to key presses need the macOS Accessibility permission.
 * Returns whether it is granted, and explains how to grant it when it is not.
 */
export function ensureAccessibilityPermission(effectName) {
  if (systemPreferences.isTrustedAccessibilityClient(false)) {
    return true;
  }
  explainAccessibilityPermission(effectName);
  return false;
}

export function explainAccessibilityPermission(effectName) {
  if (!warningOpen) {
    warningOpen = true;
    dialog.showMessageBox({
      type: 'warning',
      message: `${effectName} needs the Accessibility permission`,
      detail: 'Without it the app cannot see key presses and the keyboard would stay dark, so your current lighting was kept.\n\n'
        + 'In Accessibility settings, enable Razer macOS. If it is already listed, remove it with "-" and add it again with "+". Then select the effect again.',
      buttons: ['Open Settings', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    }).then(({ response }) => {
      if (response === 0) {
        return shell.openExternal(ACCESSIBILITY_SETTINGS_URL);
      }
    }).catch(console.error).then(() => {
      warningOpen = false;
    });
  }
}
