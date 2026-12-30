const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

export function renderPages({ site, assets, photos, accountsOn, connect, dev }) {
  const brand = esc(site.brand);
  const priceText = (p) => (p.price == null ? 'Price to be announced' : money(p.price));

  /* GitHub Pages cannot send security headers, so the policy ships in the page. */
  const policy = (sources) => [
    `default-src 'none'`,
    `script-src 'self'`,
    `style-src 'self'`,
    `img-src 'self' data:`,
    `font-src 'self'`,
    `connect-src ${sources.length ? sources.join(' ') : `'none'`}`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `object-src 'none'`,
    `require-trusted-types-for 'script'`,
    `trusted-types 'none'`,
    ...(dev ? [] : ['upgrade-insecure-requests'])
  ].join('; ');

  const layout = ({ file, title, description, body, page = '', connectTo = [], script = assets.site, index = true }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy(connectTo)}">
<meta name="referrer" content="strict-origin">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title ? `${esc(title)} | ${brand}` : `${brand} | Organic cotton in black and white`}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${site.url}${file === 'index.html' ? '' : file}">
<meta property="og:title" content="${esc(title || site.brand)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">` : '<meta name="robots" content="noindex">'}
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${assets.font}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assets.css}">
<script src="${assets.guard}"></script>
<script type="module" src="${script}"></script>
</head>
<body${page ? ` data-page="${page}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <a class="wordmark" href="index.html">${brand}</a>
  <nav class="nav" aria-label="Main">
    <a href="index.html#shop">Shop</a>
    <a href="index.html#sizing">Sizing</a>
    <a href="index.html#contact">Contact</a>
    <a href="account.html"${page ? ' aria-current="true"' : ''}>Account</a>
  </nav>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <p>${brand}</p>
  <nav aria-label="Footer">
    <a href="index.html#contact">Contact</a>
    <a href="privacy.html">Privacy</a>
  </nav>
</footer>
</body>
</html>
`;

  const picture = (product, color, { sizes }) => photos[`${product.id}-${color.id}`].map((shot, i) => `<div class="shot" data-color="${color.id}">
      <img src="${shot.src}" srcset="${shot.srcset}" sizes="${sizes}" width="${shot.width}" height="${shot.height}" alt="${esc(product.name)} in ${color.name.toLowerCase()}${i ? `, view ${i + 1}` : ''}"${i ? ' loading="lazy"' : ''}>
    </div>`).join('\n    ');

  const colorPicker = (product, selected) => `<fieldset class="colors">
        <legend class="sr">${esc(product.name)} color</legend>
        ${site.colors.map((c) => `<label><input type="radio" name="color-${product.id}" value="${c.id}"${c.id === selected ? ' checked' : ''}><span class="swatch" data-color="${c.id}"></span>${c.name}</label>`).join('\n        ')}
      </fieldset>`;

  const sizeRows = site.sizes.map((s) => `<tr>
          <th scope="row">${s.name} <span class="quiet">${s.label}</span></th>
          <td>${s.lb[0]}–${s.lb[1]} lb <span class="quiet">${s.kg[0]}–${s.kg[1]} kg</span></td>
          <td>${s.chest} in</td>
        </tr>`).join('\n        ');

  const field = ({ id, label, type = 'text', autocomplete, max, required = true, hint, extra = '' }) => `<div class="field">
      <label for="${id}">${label}${required ? '' : ' <span class="quiet">(optional)</span>'}</label>
      ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}
      <input id="${id}" name="${id}" type="${type}" autocomplete="${autocomplete}"${max ? ` maxlength="${max}"` : ''}${required ? ' required' : ''} aria-describedby="${hint ? `${id}-hint ` : ''}${id}-error"${extra}>
      <p class="error" id="${id}-error" hidden></p>
    </div>`;

  const password = ({ id, label, autocomplete, hint, checks = false }) => `<div class="field">
      <label for="${id}">${label}</label>
      ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}
      <div class="reveal">
        <input id="${id}" name="${id}" type="password" autocomplete="${autocomplete}" maxlength="128" required autocapitalize="none" spellcheck="false" aria-describedby="${hint ? `${id}-hint ` : ''}${id}-error"${checks ? ' data-new-password' : ''}>
        <button type="button" data-reveal="${id}" aria-pressed="false">Show</button>
      </div>
      <p class="error" id="${id}-error" hidden></p>
    </div>`;
  const passwordHint = 'At least 12 characters. A few unrelated words works well.';

  const sizeSelect = (id, label) => `<div class="field">
      <label for="${id}">${label}</label>
      <select id="${id}" name="${id}">
        <option value="">Not sure yet</option>
        ${site.sizes.map((s) => `<option value="${s.id}">${s.name}</option>`).join('')}
      </select>
    </div>`;

  const status = `<p class="status" role="status" data-status hidden></p>`;
  const pages = {};
  const add = (o) => { pages[o.file] = layout(o); };

  /* ---------- Home ---------- */
  add({
    file: 'index.html',
    title: '',
    description: 'A T-shirt and a hoodie in 100% organic cotton. Black or white, US sizes Medium to 2XL.',
    connectTo: ['https://api.web3forms.com'],
    body: `<section class="intro" id="shop">
  <h1>Organic cotton, in black and white.</h1>
  <p>One T-shirt and one hoodie. Both are 100% organic cotton, in US sizes Medium to 2XL.</p>
</section>
<div class="panels">
${site.products.map((p, i) => `  <article class="panel" data-product="${p.id}">
    <a class="stage" href="${p.id}.html" tabindex="-1" aria-hidden="true">
      ${site.colors.map((c) => picture(p, c, { sizes: '(min-width: 440px) 50vw, 100vw' })).join('\n      ')}
    </a>
    <div class="caption">
      <div>
        <h2><a href="${p.id}.html" data-product-link>${esc(p.name)}</a></h2>
        <p>${priceText(p)}</p>
      </div>
      ${colorPicker(p, i % 2 ? 'white' : 'black')}
    </div>
  </article>`).join('\n')}
</div>

<section class="band sizing" id="sizing" aria-labelledby="sizing-title">
  <div>
    <h2 id="sizing-title">Find your size</h2>
    <p>The T-shirt and the hoodie use the same US sizes, so one answer covers both.</p>
    <form class="finder" id="finder" novalidate>
      <label for="weight">Your weight</label>
      <div class="finder-row">
        <input id="weight" type="text" inputmode="decimal" autocomplete="off" maxlength="5" aria-describedby="finder-result">
        <fieldset class="units">
          <legend class="sr">Unit</legend>
          <label><input type="radio" name="unit" value="lb" checked><span>lb</span></label>
          <label><input type="radio" name="unit" value="kg"><span>kg</span></label>
        </fieldset>
      </div>
      <p class="finder-result" id="finder-result" role="status">Enter your weight to see a size.</p>
    </form>
  </div>
  <div>
    <div class="table-wrap">
      <table>
        <caption class="sr">US size guide</caption>
        <thead><tr><th scope="col">US size</th><th scope="col">Weight</th><th scope="col">Chest</th></tr></thead>
        <tbody>
        ${sizeRows}
        </tbody>
      </table>
    </div>
    <p class="quiet">Approximate. Height and build change the fit, so if you are between sizes, go up for a looser fit.</p>
  </div>
</section>

<section class="band contact" id="contact" aria-labelledby="contact-title">
  <div>
    <h2 id="contact-title">Contact me</h2>
    <p>Questions about fit, color or when something will be available? Send a message and I’ll reply by email.</p>
  </div>
  <form id="contact-form" class="form" novalidate>
    <p class="about" id="about" hidden><span id="about-text"></span> <button type="button" id="about-clear">Remove</button></p>
    ${field({ id: 'name', label: 'Name', autocomplete: 'name', max: 80 })}
    ${field({ id: 'email', label: 'Email', type: 'email', autocomplete: 'email', max: 254 })}
    ${field({ id: 'phone', label: 'Phone', type: 'tel', autocomplete: 'tel', max: 30, required: false })}
    <div class="field">
      <label for="message">Message</label>
      <textarea id="message" name="message" rows="5" maxlength="3000" required aria-describedby="message-error"></textarea>
      <p class="error" id="message-error" hidden></p>
    </div>
    <div class="trap" aria-hidden="true"><label>Leave this empty <input type="text" name="botcheck" tabindex="-1" autocomplete="off"></label></div>
    ${status}
    <div class="fallback" id="contact-fallback" hidden>
      <a class="button" id="contact-mailto" href="#">Send it from my email app</a>
      <button type="button" class="button plain" id="contact-copy">Copy message</button>
    </div>
    <button class="button" type="submit">Send message</button>
  </form>
</section>`
  });

  /* ---------- Products ---------- */
  for (const p of site.products) {
    add({
      file: `${p.id}.html`,
      title: p.name,
      description: `${p.name} in 100% organic cotton. Black or white, US sizes Medium to 2XL.`,
      body: `<article class="product panel" data-product="${p.id}">
  <div class="stage">
    ${site.colors.map((c) => picture(p, c, { sizes: '(min-width: 600px) 50vw, 100vw' })).join('\n    ')}
  </div>
  <div class="details">
    <h1>${esc(p.name)}</h1>
    <p class="price">${priceText(p)}</p>
    <p>100% organic cotton.</p>
    <h2 class="label">Color</h2>
    ${colorPicker(p, 'black')}
    <h2 class="label">US size</h2>
    <fieldset class="sizes">
      <legend class="sr">Size</legend>
      ${site.sizes.map((s) => `<label><input type="radio" name="size" value="${s.id}"><span>${s.label}</span></label>`).join('\n      ')}
    </fieldset>
    <p class="quiet" id="size-note" role="status">Pick a size to see who it fits.</p>
    <a class="button" id="ask" href="index.html?item=${p.id}#contact">Ask about this ${p.short}</a>
    <p><a href="index.html#sizing">Not sure? Find your size</a></p>
  </div>
</article>`
    });
  }

  /* ---------- Accounts ---------- */
  const account = (o) => add({
    ...o,
    index: false,
    script: assets.account,
    connectTo: connect,
    body: `<section class="card">
${accountsOn ? o.body : `  <h1>${esc(o.title)}</h1>
  <p>Accounts are not open yet. You can still <a href="index.html#contact">send a message</a>.</p>`}
</section>`
  });

  account({
    file: 'register.html', page: 'register', title: 'Create an account',
    description: 'Create an account.',
    body: `  <h1>Create an account</h1>
  <p>Save your name and sizes for next time.</p>
  <form class="form" id="register-form" novalidate>
    <div class="pair">
    ${field({ id: 'first-name', label: 'First name', autocomplete: 'given-name', max: 60 })}
    ${field({ id: 'last-name', label: 'Last name', autocomplete: 'family-name', max: 60 })}
    </div>
    ${field({ id: 'email', label: 'Email', type: 'email', autocomplete: 'username', max: 254, extra: ' autocapitalize="none" spellcheck="false"' })}
    ${password({ id: 'password', label: 'Password', autocomplete: 'new-password', hint: passwordHint, checks: true })}
    ${status}
    <button class="button" type="submit">Create account</button>
    <p class="quiet">What we store and why is in the <a href="privacy.html">privacy notice</a>.</p>
  </form>
  <p>Already have an account? <a href="sign-in.html">Sign in</a></p>`
  });

  account({
    file: 'sign-in.html', page: 'sign-in', title: 'Sign in',
    description: 'Sign in to your account.',
    body: `  <h1>Sign in</h1>
  <form class="form" id="sign-in-form" novalidate>
    ${status}
    ${field({ id: 'email', label: 'Email', type: 'email', autocomplete: 'username', max: 254, extra: ' autocapitalize="none" spellcheck="false"' })}
    ${password({ id: 'password', label: 'Password', autocomplete: 'current-password' })}
    <label class="check"><input type="checkbox" id="keep" name="keep"><span>Keep me signed in on this device</span></label>
    <button class="button" type="submit">Sign in</button>
  </form>
  <p><a href="forgot-password.html">Forgot your password?</a></p>
  <p>New here? <a href="register.html">Create an account</a></p>`
  });

  account({
    file: 'forgot-password.html', page: 'forgot-password', title: 'Reset your password',
    description: 'Reset your password.',
    body: `  <h1>Reset your password</h1>
  <p>Enter your email and we’ll send you a link to choose a new one.</p>
  <form class="form" id="forgot-form" novalidate>
    ${field({ id: 'email', label: 'Email', type: 'email', autocomplete: 'username', max: 254, extra: ' autocapitalize="none" spellcheck="false"' })}
    ${status}
    <button class="button" type="submit">Send reset link</button>
  </form>
  <p><a href="sign-in.html">Back to sign in</a></p>`
  });

  account({
    file: 'verify-email.html', page: 'verify-email', title: 'Check your inbox',
    description: 'Confirm your email address.',
    body: `  <h1>Check your inbox</h1>
  <p>We sent a link to <strong id="verify-address">your email address</strong>. Open it to finish setting up your account.</p>
  <p class="quiet">Nothing there after a few minutes? Look in spam. If this address already had an account, the email is a password reset link instead.</p>
  ${status}
  <div class="stack" id="verify-actions" hidden>
    <button class="button" type="button" id="verify-done">I’ve confirmed it</button>
    <button class="button plain" type="button" id="verify-resend">Send the link again</button>
  </div>
  <p><a href="sign-in.html" id="verify-switch">Use a different account</a></p>`
  });

  account({
    file: 'account-action.html', page: 'account-action', title: 'Confirm it’s you',
    description: 'Confirm an account change.',
    body: `  <h1 id="action-title">One moment</h1>
  <p id="action-text">Checking your link.</p>
  ${status}
  <form class="form" id="action-form" novalidate hidden>
    <div id="action-current" hidden>
    ${password({ id: 'current-password', label: 'Your password', autocomplete: 'current-password' })}
    </div>
    <div id="action-new" hidden>
    ${password({ id: 'new-password', label: 'New password', autocomplete: 'new-password', hint: passwordHint, checks: true })}
    </div>
    ${status}
    <button class="button" type="submit" id="action-submit">Continue</button>
  </form>
  <p id="action-next" hidden><a href="sign-in.html">Go to sign in</a></p>`
  });

  account({
    file: 'account.html', page: 'account', title: 'Your account',
    description: 'Your account.',
    body: `  <div id="account-loading"><h1>Your account</h1><p>Loading your details.</p></div>
  <div id="account" hidden>
    <div class="account-head">
      <div><h1>Your account</h1><p id="account-email" class="quiet"></p></div>
      <button class="button plain" type="button" id="sign-out">Sign out</button>
    </div>

    <form class="form" id="profile-form" novalidate>
      <h2>Details</h2>
      <div class="pair">
      ${field({ id: 'first-name', label: 'First name', autocomplete: 'given-name', max: 60 })}
      ${field({ id: 'last-name', label: 'Last name', autocomplete: 'family-name', max: 60 })}
      </div>
      <div class="pair">
      ${sizeSelect('tee-size', 'T-shirt size')}
      ${sizeSelect('hoodie-size', 'Hoodie size')}
      </div>
      ${status}
      <button class="button" type="submit">Save details</button>
    </form>

    <details class="drawer"><summary>Change password</summary>
      <form class="form" id="password-form" novalidate>
        ${password({ id: 'pw-current', label: 'Current password', autocomplete: 'current-password' })}
        ${password({ id: 'pw-new', label: 'New password', autocomplete: 'new-password', hint: passwordHint, checks: true })}
        ${status}
        <button class="button" type="submit">Change password</button>
        <p class="quiet">This signs you out on your other devices.</p>
      </form>
    </details>

    <details class="drawer"><summary>Change email</summary>
      <form class="form" id="email-form" novalidate>
        ${field({ id: 'new-email', label: 'New email', type: 'email', autocomplete: 'email', max: 254, extra: ' autocapitalize="none" spellcheck="false"' })}
        ${password({ id: 'email-password', label: 'Current password', autocomplete: 'current-password' })}
        ${status}
        <button class="button" type="submit">Send confirmation link</button>
        <p class="quiet">Your email changes once you open the link sent to the new address.</p>
      </form>
    </details>

    <details class="drawer"><summary>Delete account</summary>
      <form class="form" id="delete-form" novalidate>
        <p>This permanently deletes your sign-in and saved details.</p>
        ${password({ id: 'delete-password', label: 'Current password', autocomplete: 'current-password' })}
        ${status}
        <button class="button danger" type="submit">Delete account</button>
      </form>
    </details>
  </div>`
  });

  /* ---------- Privacy and 404 ---------- */
  add({
    file: 'privacy.html', title: 'Privacy', description: 'What this site stores and why.',
    body: `<section class="card prose">
  <h1>Privacy</h1>
  <p>This site has no ads, no analytics and no tracking. Here is what it does handle.</p>
  <h2>If you send a message</h2>
  <p>Your name, email, phone number (if you give one) and message are sent to our inbox through a service called Web3Forms.</p>
  <h2>If you create an account</h2>
  <p>Your email address and password are handled by Google Firebase Authentication. Your password is stored only as a salted hash, which means nobody here can read it. Your name and saved sizes are kept in Google Cloud Firestore, where only your own signed-in account can open them.</p>
  <p>When you sign up or change your password on the account page, we check it against known data breaches using Have I Been Pwned. Only the first five characters of a scrambled version are sent, never the password.</p>
  <h2>On your device</h2>
  <p>Your browser keeps you signed in until you close the tab, or longer if you choose “Keep me signed in”.</p>
  <h2>Hosting</h2>
  <p>GitHub hosts this site and may log visitor IP addresses for security.</p>
  <h2>Deleting your information</h2>
  <p>You can delete your account from the <a href="account.html">account page</a>. For anything else, <a href="index.html#contact">send a message</a>.</p>
</section>`
  });

  add({
    file: '404.html', title: 'Page not found', description: 'Page not found.', index: false,
    body: `<section class="card">
  <h1>Page not found</h1>
  <p>That page doesn’t exist. <a href="index.html">Go to the shop</a></p>
</section>`
  });
  /* GitHub serves 404.html at any missing path, so its links must be absolute. */
  if (!dev) pages['404.html'] = pages['404.html'].replace(/(href|src)="(?!https?:|#|data:)([^"]*)"/g, (_, a, u) => `${a}="${new URL(site.url).pathname}${u}"`);

  return pages;
}
