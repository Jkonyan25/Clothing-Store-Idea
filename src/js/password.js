/* Password rules follow current NIST guidance: length and breach checks matter,
   forced symbols do not. Returns a message, or '' when the password is fine. */
export async function checkNewPassword(password, email = '', brand = '') {
  if (password.length < 12) return 'Use at least 12 characters.';
  if (new Set(password.toLowerCase()).size < 5) return 'Use a wider mix of characters.';
  const lower = password.toLowerCase();
  const local = email.trim().toLowerCase().split('@')[0];
  if (local.length >= 4 && lower.includes(local)) return 'Leave your email address out of your password.';
  if (lower.replace(/\s/g, '').includes(brand.toLowerCase().replace(/\s/g, ''))) return 'Leave the store name out of your password.';
  if (await isBreached(password)) return 'This password has appeared in a data breach. Choose a different one.';
  return '';
}

/* Have I Been Pwned range lookup. Only the first 5 characters of the SHA-1 hash
   leave the browser, so the service never learns the password. If the service
   can't be reached the check is skipped rather than blocking sign-up. */
async function isBreached(password) {
  try {
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(4_000), referrerPolicy: 'no-referrer'
    });
    if (!response.ok) return false;
    return (await response.text()).split('\n').some((line) => {
      const [suffix, count] = line.trim().split(':');
      return suffix === hash.slice(5) && Number(count) > 0;
    });
  } catch {
    return false;
  }
}
