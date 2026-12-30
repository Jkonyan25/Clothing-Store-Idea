export const SITE = __SITE__;
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/* Everything is written with textContent, never as HTML, so nothing a visitor
   types can turn into markup or script. */
export function setStatus(root, message, kind = 'error') {
  const box = $('[data-status]', root);
  if (!box) return;
  box.textContent = message || '';
  box.dataset.kind = kind;
  box.hidden = !message;
}

export function setError(input, message) {
  const box = document.getElementById(`${input.id}-error`);
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (box) {
    box.textContent = message || '';
    box.hidden = !message;
  }
  return !message;
}

export const cleanLine = (value) => value.normalize('NFC').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
export const isEmail = (value) => value.length <= 254 && /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/.test(value);

export function requireText(input, message) {
  return setError(input, cleanLine(input.value) ? '' : message);
}
export function requireEmail(input) {
  const value = input.value.trim();
  if (!value) return setError(input, 'Enter your email address.');
  return setError(input, isEmail(value) ? '' : 'Enter a full email address, like name@example.com.');
}
export function focusFirstError(form) {
  $('[aria-invalid="true"]', form)?.focus();
}

export async function busy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}
