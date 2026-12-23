/**
 * Asks a yes/no question and blocks until it is answered, like window.confirm.
 *
 * Use this instead of window.confirm: on Windows, Electron leaves the page without keyboard
 * focus after window.confirm closes, so no editor or input can be typed in until the window
 * itself is refocused.
 */
export function confirmDialog(message: string, cancelLabel: string): boolean {
  if (typeof window === 'undefined') return true;
  const native = window.dbvolt?.windowControls?.confirm;
  if (typeof native === 'function') return native(message, cancelLabel);
  return typeof window.confirm === 'function' ? window.confirm(message) : true;
}
