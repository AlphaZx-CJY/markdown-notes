export type ToastTone = 'success' | 'error' | 'info';

export function showToast(message: string, tone: ToastTone = 'success'): void {
  window.dispatchEvent(new CustomEvent('shimo:toast', { detail: { message, tone } }));
}
