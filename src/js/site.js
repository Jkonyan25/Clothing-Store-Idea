import { $, $$, SITE, busy, cleanLine, focusFirstError, requireEmail, requireText, setError, setStatus } from './ui.js';

const byId = (list, id) => list.find((entry) => entry.id === id);
const params = new URLSearchParams(location.search);

/* ---------- Color: keep links in step with the chosen color ---------- */
for (const panel of $$('[data-product]')) {
  const id = panel.dataset.product;
  const radios = $$(`input[name="color-${id}"]`, panel);
  const wanted = panel.classList.contains('product') && byId(SITE.colors, params.get('color'));
  if (wanted) radios.find((r) => r.value === wanted.id).checked = true;
  const update = () => {
    const color = radios.find((r) => r.checked).value;
    for (const link of $$(`a[href^="${id}.html"]`, panel)) link.setAttribute('href', `${id}.html?color=${color}`);
    updateProduct(panel, color);
  };
  panel.addEventListener('change', update);
  update();
}

function updateProduct(panel, color) {
  const ask = $('#ask', panel);
  if (!ask) return;
  const size = byId(SITE.sizes, $('input[name="size"]:checked', panel)?.value);
  const query = new URLSearchParams({ item: panel.dataset.product, color });
  if (size) {
    query.set('size', size.id);
    $('#size-note').textContent = `${size.name} usually fits ${size.lb[0]} to ${size.lb[1]} lb (${size.kg[0]} to ${size.kg[1]} kg).`;
  }
  ask.setAttribute('href', `index.html?${query}#contact`);
}

/* ---------- Size finder ---------- */
const finder = $('#finder');
if (finder) {
  const result = $('#finder-result');
  const find = () => {
    const raw = $('#weight').value.trim().replace(',', '.');
    if (!raw) { result.textContent = 'Enter your weight to see a size.'; return; }
    const weight = Number(raw);
    if (!(weight > 0)) { result.textContent = 'Enter your weight as a number.'; return; }
    const unit = $('input[name="unit"]:checked', finder).value;
    const lb = Math.round(unit === 'kg' ? weight * 2.20462 : weight);
    const smallest = SITE.sizes[0];
    const largest = SITE.sizes.at(-1);
    if (lb < smallest.lb[0]) result.textContent = `${smallest.name} is the smallest size and may fit loose on you.`;
    else if (lb > largest.lb[1]) result.textContent = `${largest.name} is the largest size and may fit tight on you.`;
    else result.textContent = `Your size is ${SITE.sizes.find((s) => lb <= s.lb[1]).name}.`;
  };
  finder.addEventListener('input', find);
  finder.addEventListener('submit', (event) => { event.preventDefault(); find(); });
}

/* ---------- Contact form ---------- */
const form = $('#contact-form');
if (form) {
  const fields = { name: $('#name'), email: $('#email'), phone: $('#phone'), message: $('#message') };
  const fallback = $('#contact-fallback');

  /* Only known product, color and size ids are accepted from the address bar. */
  const product = byId(SITE.products, params.get('item'));
  let about = product
    ? [product.name, byId(SITE.colors, params.get('color'))?.name, byId(SITE.sizes, params.get('size'))?.name].filter(Boolean).join(', ')
    : '';
  if (about) {
    $('#about-text').textContent = `About: ${about}`;
    $('#about').hidden = false;
    $('#about-clear').addEventListener('click', () => { about = ''; $('#about').hidden = true; fields.name.focus(); });
  }

  const validate = {
    name: () => requireText(fields.name, 'Enter your name.'),
    email: () => requireEmail(fields.email),
    message: () => setError(fields.message, fields.message.value.trim() ? '' : 'Write a message.')
  };
  for (const [key, check] of Object.entries(validate)) {
    fields[key].addEventListener('input', () => { if (fields[key].getAttribute('aria-invalid') === 'true') check(); });
  }

  let lastSent = 0;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.elements.botcheck.value) return;
    fallback.hidden = true;
    const valid = Object.values(validate).map((check) => check()).every(Boolean);
    if (!valid) { setStatus(form, ''); focusFirstError(form); return; }
    if (Date.now() - lastSent < 30_000) {
      setStatus(form, 'Your last message was just sent. Wait a moment before sending another.');
      return;
    }

    const details = {
      name: cleanLine(fields.name.value),
      email: fields.email.value.trim(),
      phone: cleanLine(fields.phone.value),
      message: fields.message.value.trim()
    };
    setStatus(form, '');
    const sent = await busy($('button[type="submit"]', form), 'Sending', () => send(details, about));
    if (sent) {
      lastSent = Date.now();
      form.reset();
      setStatus(form, `Message sent. I’ll reply to ${details.email}.`, 'success');
      return;
    }
    const text = [about ? `About: ${about}\n` : '', details.message, '', details.name, details.email, details.phone].join('\n').trim();
    $('#contact-mailto').href = `mailto:${SITE.contact.inbox}?subject=${encodeURIComponent(SITE.contact.subject)}&body=${encodeURIComponent(text)}`;
    $('#contact-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        setStatus(form, `Copied. Send it to ${SITE.contact.inbox}.`, 'success');
      } catch {
        setStatus(form, `Your browser blocked copying. Email ${SITE.contact.inbox} instead.`);
      }
    };
    fallback.hidden = false;
    setStatus(form, 'Your message didn’t send, but nothing you wrote is lost. Send it another way below, or try again.');
  });
}

async function send(details, about) {
  try {
    const response = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        access_key: SITE.contact.web3formsKey,
        subject: `${SITE.contact.subject} from ${details.name}`,
        from_name: `${SITE.brand} website`,
        name: details.name,
        email: details.email,
        ...(details.phone && { phone: details.phone }),
        ...(about && { Item: about }),
        message: details.message
      })
    });
    /* Web3Forms can answer 200 while refusing to deliver, so check `success`. */
    const body = await response.json().catch(() => null);
    return response.ok && body?.success === true;
  } catch {
    return false;
  }
}
