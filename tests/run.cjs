/* End-to-end tests for accounts, database rules and the contact form.
   Runs against the Firebase emulators, never the live project: npm test */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

const SITE = 'http://127.0.0.1:4173/';
const AUTH = 'http://127.0.0.1:9099';
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-store/databases/(default)/documents';
const GOOD = 'maple river candle fog';
const BREACHED = 'correct horse battery';
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex').toUpperCase();

const json = async (url, body, headers = {}, method = body ? 'POST' : 'GET') => {
  const response = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => null) };
};
const latestCode = async (email, type) => {
  const { body } = await json(`${AUTH}/emulator/v1/projects/demo-store/oobCodes`);
  return body.oobCodes.filter((c) => c.email === email && c.requestType === type).at(-1)?.oobCode;
};
const signUp = async (email, verified) => {
  const { body } = await json(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, { email, password: GOOD, returnSecureToken: true });
  if (verified) await json(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-store/accounts:update`, { localId: body.localId, emailVerified: true }, { authorization: 'Bearer owner' });
  const again = await json(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, { email, password: GOOD, returnSecureToken: true });
  return { uid: body.localId, token: again.body.idToken };
};

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  await json(`${AUTH}/identitytoolkit.googleapis.com/v2/projects/demo-store/config?updateMask=emailPrivacyConfig`,
    { emailPrivacyConfig: { enableImprovedEmailPrivacy: true } }, { authorization: 'Bearer owner' }, 'PATCH');

  const problems = [];
  const lookups = [];
  const visitor = async (options) => {
    const context = await browser.newContext(options);
    await context.route('https://api.pwnedpasswords.com/**', (route) => {
      lookups.push({ url: route.request().url(), body: route.request().postData() });
      const hash = sha1(BREACHED);
      route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: `${'0'.repeat(35)}:0\r\n${hash.slice(5)}:912` });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (/Content Security Policy|TrustedHTML|TrustedScript/i.test(m.text())) problems.push(m.text()); });
    return page;
  };
  const open = (page, file) => page.goto(SITE + file);
  const signIn = async (page, email, password) => {
    await open(page, 'sign-in.html');
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.click('button[type=submit]');
  };
  const register = async (page, email, password = GOOD, first = 'Ana Maria', last = 'De Leon') => {
    await open(page, 'register.html');
    await page.fill('#first-name', first);
    await page.fill('#last-name', last);
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.click('button[type=submit]');
  };
  const actionLink = (mode, code) => `account-action.html?mode=${mode}&oobCode=${encodeURIComponent(code)}`;
  const statusOf = async (page, scope = '') => {
    await page.waitForSelector(`${scope} [data-status]:not([hidden])`);
    return page.textContent(`${scope} [data-status]:not([hidden])`);
  };

  const tests = {
    async 'weak and breached passwords are refused, and only 5 hash characters are sent'() {
      const page = await visitor();
      await register(page, 'weak@example.com', 'short');
      assert.match(await page.textContent('#password-error'), /12 characters/);
      await page.fill('#password', 'aaaaaaaaaaaaaaaa');
      await page.click('button[type=submit]');
      await page.waitForFunction(() => /wider mix/.test(document.querySelector('#password-error').textContent));
      await page.fill('#password', BREACHED);
      await page.click('button[type=submit]');
      await page.waitForFunction(() => /data breach/.test(document.querySelector('#password-error').textContent));
      const last = lookups.find((l) => l.url.endsWith(sha1(BREACHED).slice(0, 5)));
      assert.ok(last && !last.body, 'lookup carries the 5-character prefix only');
      const attempt = await json(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-store/accounts:query`, {}, { authorization: 'Bearer owner' });
      assert.ok(!(attempt.body.userInfo || []).some((u) => u.email === 'weak@example.com'), 'no account was made');
    },

    async 'sign up, confirm by email, save details, sign out, sign back in'() {
      const email = 'ana@example.com';
      const page = await visitor();
      await register(page, email);
      await page.waitForURL('**/verify-email.html');
      await page.waitForFunction((e) => document.querySelector('#verify-address').textContent === e, email);
      await open(page, 'account.html');
      await page.waitForURL('**/verify-email.html');

      const other = await visitor();
      await open(other, actionLink('verifyEmail', await latestCode(email, 'VERIFY_EMAIL')));
      await other.waitForSelector('#action-form:not([hidden])');
      assert.ok(!other.url().includes('oobCode'), 'the one-time code is removed from the address bar');
      await other.fill('#current-password', 'not the password');
      await other.click('#action-submit');
      assert.match(await statusOf(other), /don’t match/);
      await page.click('#verify-done');
      assert.match(await statusOf(page), /Not confirmed yet/);
      await other.fill('#current-password', GOOD);
      await other.click('#action-submit');
      await other.waitForURL('**/account.html');

      await page.click('#verify-done');
      await page.waitForURL('**/account.html');
      await page.waitForSelector('#account:not([hidden])');
      assert.equal(await page.inputValue('#first-name'), 'Ana Maria');
      assert.equal(await page.inputValue('#last-name'), 'De Leon');
      await page.fill('#last-name', '<img src=x onerror=alert(1)>');
      await page.selectOption('#tee-size', 'xl');
      await page.click('#profile-form button[type=submit]');
      assert.match(await statusOf(page, '#profile-form'), /saved/);
      await page.reload();
      await page.waitForSelector('#account:not([hidden])');
      assert.equal(await page.inputValue('#last-name'), '<img src=x onerror=alert(1)>');
      assert.equal(await page.inputValue('#tee-size'), 'xl');
      assert.equal(await page.locator('main img').count(), 0, 'markup in a name stays text');
      await page.click('#sign-out');
      await page.waitForURL('**/sign-in.html');
      await open(page, 'account.html');
      await page.waitForURL('**/sign-in.html');
      await signIn(page, email, GOOD);
      await page.waitForURL('**/account.html');
    },

    async 'signing up with a taken address looks the same and only emails the owner'() {
      await signUp('taken@example.com', true);
      const page = await visitor();
      await register(page, 'taken@example.com', 'violet garden ladder ink');
      await page.waitForURL('**/verify-email.html');
      await page.waitForFunction(() => document.querySelector('#verify-address').textContent === 'taken@example.com');
      assert.ok(await latestCode('taken@example.com', 'PASSWORD_RESET'));
      await signIn(page, 'taken@example.com', 'violet garden ladder ink');
      assert.match(await statusOf(page), /don’t match/);
    },

    async 'sign-in and reset give the same answer for known and unknown addresses'() {
      await signUp('known@example.com', true);
      const page = await visitor();
      const answers = [];
      for (const email of ['known@example.com', 'nobody@example.com']) {
        await signIn(page, email, 'wrong password here');
        answers.push(await statusOf(page));
        await open(page, 'forgot-password.html');
        await page.fill('#email', email);
        await page.click('button[type=submit]');
        answers.push(await statusOf(page));
      }
      assert.deepEqual(answers.slice(0, 2), answers.slice(2));
    },

    async 'password reset replaces the old password and links work once'() {
      const email = 'reset@example.com';
      await signUp(email, true);
      const page = await visitor();
      await open(page, 'forgot-password.html');
      await page.fill('#email', email);
      await page.click('button[type=submit]');
      await statusOf(page);
      const code = await latestCode(email, 'PASSWORD_RESET');
      await open(page, actionLink('resetPassword', code));
      await page.waitForSelector('#action-form:not([hidden])');
      await page.fill('#new-password', 'silver otter piano lamp');
      await page.click('#action-submit');
      await page.waitForFunction(() => document.querySelector('#action-title').textContent === 'Password changed');
      await signIn(page, email, GOOD);
      assert.match(await statusOf(page), /don’t match/);
      await signIn(page, email, 'silver otter piano lamp');
      await page.waitForURL('**/account.html');
      await open(page, actionLink('resetPassword', code));
      assert.match(await statusOf(page), /already been used/);
    },

    async 'changing the password or email needs the current password'() {
      const email = 'change@example.com';
      await signUp(email, true);
      const page = await visitor();
      await signIn(page, email, GOOD);
      await page.waitForSelector('#account:not([hidden])');
      await page.click('text=Change password');
      await page.fill('#pw-current', 'wrong password here');
      await page.fill('#pw-new', 'copper meadow violin tide');
      await page.click('#password-form button[type=submit]');
      assert.match(await statusOf(page, '#password-form'), /don’t match/);
      await page.fill('#pw-current', GOOD);
      await page.click('#password-form button[type=submit]');
      await page.waitForFunction(() => /changed/.test(document.querySelector('#password-form [data-status]').textContent));
      await page.click('text=Change email');
      await page.fill('#new-email', 'changed@example.com');
      await page.fill('#email-password', 'copper meadow violin tide');
      await page.click('#email-form button[type=submit]');
      assert.match(await statusOf(page, '#email-form'), /Check changed@example.com/);
      const code = await latestCode(email, 'VERIFY_AND_CHANGE_EMAIL') || await latestCode('changed@example.com', 'VERIFY_AND_CHANGE_EMAIL');
      await open(page, actionLink('verifyAndChangeEmail', code));
      await page.waitForSelector('#action-form:not([hidden])');
      if (await page.isVisible('#current-password')) await page.fill('#current-password', 'copper meadow violin tide');
      await page.click('#action-submit');
      await page.waitForFunction(() => document.querySelector('#action-title').textContent === 'Email changed');
      await signIn(page, 'changed@example.com', 'copper meadow violin tide');
      await page.waitForURL('**/account.html');
    },

    async 'deleting an account removes the sign-in and the saved details'() {
      const email = 'delete@example.com';
      const { uid } = await signUp(email, true);
      const page = await visitor();
      await signIn(page, email, GOOD);
      await page.waitForSelector('#account:not([hidden])');
      await page.fill('#first-name', 'Del');
      await page.fill('#last-name', 'Ete');
      await page.click('#profile-form button[type=submit]');
      await statusOf(page, '#profile-form');
      const admin = { authorization: 'Bearer owner' };
      assert.equal((await json(`${DOCS}/users/${uid}`, null, admin)).status, 200);
      await page.click('summary:has-text("Delete account")');
      await page.fill('#delete-password', GOOD);
      await page.click('#delete-form button[type=submit]');
      await page.waitForURL('**/sign-in.html');
      assert.match(await statusOf(page), /deleted/);
      assert.equal((await json(`${DOCS}/users/${uid}`, null, admin)).status, 404);
      await signIn(page, email, GOOD);
      assert.match(await statusOf(page), /don’t match/);
    },

    async 'sessions end with the tab, and idle sessions are signed out'() {
      await signUp('idle@example.com', true);
      const page = await visitor();
      await signIn(page, 'idle@example.com', GOOD);
      await page.waitForURL('**/account.html');
      const second = await page.context().newPage();
      await second.goto(`${SITE}account.html`);
      await second.waitForURL('**/sign-in.html');
      await page.evaluate(() => localStorage.setItem('account-last-active', String(Date.now() - 15 * 86_400_000)));
      await page.goto(`${SITE}account.html`);
      await page.waitForURL('**/sign-in.html');
    },

    async 'pages stay blank inside another site’s frame'() {
      const page = await visitor();
      await page.route('http://127.0.0.1:4173/evil', (r) => r.fulfill({ contentType: 'text/html', body: '<iframe src="/sign-in.html" width=600 height=600></iframe>' }));
      await page.goto(`${SITE}evil`);
      const frame = page.frames()[1];
      await frame.waitForLoadState();
      assert.equal(await frame.locator('body').isVisible(), false);
    },

    async 'database rules refuse everything except your own verified profile'() {
      const a = await signUp('rules-a@example.com', true);
      const b = await signUp('rules-b@example.com', true);
      const c = await signUp('rules-c@example.com', false);
      const as = (who) => (who ? { authorization: `Bearer ${who.token}` } : {});
      const write = (who, target, { extra = {}, skip, time = ['createdAt', 'updatedAt'], collection = 'users', first = 'Ana' } = {}) => {
        const fields = { firstName: { stringValue: first }, lastName: { stringValue: 'Lee' }, teeSize: { stringValue: 'm' }, hoodieSize: { stringValue: '' }, ...extra };
        if (skip) delete fields[skip];
        return json(`${DOCS}:commit`, { writes: [{
          update: { name: `projects/demo-store/databases/(default)/documents/${collection}/${target}`, fields },
          updateTransforms: time.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }))
        }] }, as(who)).then((r) => r.status);
      };
      const read = (who, target) => json(`${DOCS}/users/${target}`, null, as(who)).then((r) => r.status);
      assert.equal(await write(a, a.uid), 200, 'owner can create');
      assert.equal(await read(a, a.uid), 200, 'owner can read');
      /* One at a time, so a refusal is never confused with two writes colliding. */
      const refused = {
        'signed out read': () => read(null, a.uid),
        'someone else’s read': () => read(b, a.uid),
        'someone else’s write': () => write(b, a.uid),
        'signed out write': () => write(null, 'x'),
        'unverified write': () => write(c, c.uid),
        'unverified read': () => read(c, c.uid),
        'listing accounts': () => json(`${DOCS}/users`, null, as(a)).then((r) => r.status),
        'querying accounts': () => json(`${DOCS}:runQuery`, { structuredQuery: { from: [{ collectionId: 'users' }] } }, as(a)).then((r) => r.status),
        'someone else’s delete': () => json(`${DOCS}/users/${a.uid}`, null, as(b), 'DELETE').then((r) => r.status),
        'extra field': () => write(b, b.uid, { extra: { isAdmin: { booleanValue: true } } }),
        'missing field': () => write(b, b.uid, { skip: 'teeSize' }),
        'made-up size': () => write(b, b.uid, { extra: { teeSize: { stringValue: '9xl' } } }),
        'oversized name': () => write(b, b.uid, { first: 'x'.repeat(61) }),
        'wrong type': () => write(b, b.uid, { extra: { firstName: { integerValue: 5 } } }),
        'back-dated time': () => write(b, b.uid, { time: ['updatedAt'], extra: { createdAt: { timestampValue: '2020-01-01T00:00:00Z' } } }),
        'rewriting the creation time': () => write(a, a.uid),
        'another collection': () => write(a, 'x', { collection: 'admins' })
      };
      for (const [name, attempt] of Object.entries(refused)) assert.equal(await attempt(), 403, name);
      /* Forged tokens can't be tested here: the emulator accepts unsigned tokens
         by design. The live service checks Google's signature on every request. */
    },

    async 'contact form sends, carries the product, and never loses a message'() {
      const page = await visitor();
      const sent = [];
      let reply = { status: 200, body: { success: true } };
      await page.route('https://api.web3forms.com/submit', (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
        sent.push(route.request().postDataJSON());
        return route.fulfill({ status: reply.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(reply.body) });
      });
      await open(page, 'hoodie.html');
      await page.click('label:has(input[value=white])');
      await page.click('label:has(input[value=xl])');
      await page.click('#ask');
      await page.waitForURL(/index\.html\?item=hoodie&color=white&size=xl#contact/);
      assert.equal(await page.textContent('#about-text'), 'About: Organic Cotton Hoodie, White, X-Large');
      await page.click('#contact-form button[type=submit]');
      assert.equal(await page.textContent('#name-error'), 'Enter your name.');
      assert.equal(sent.length, 0);
      await page.fill('#name', 'Sam');
      await page.fill('#email', 'sam@example.com');
      await page.fill('#message', 'Is this in stock?');
      reply = { status: 200, body: { success: false, message: 'bad key' } };
      await page.click('#contact-form button[type=submit]');
      assert.match(await statusOf(page, '#contact-form'), /didn’t send/);
      assert.equal(await page.inputValue('#message'), 'Is this in stock?');
      assert.match(await page.getAttribute('#contact-mailto', 'href'), /^mailto:Hookahbyhov@gmail\.com\?.*in%20stock/);
      reply = { status: 200, body: { success: true } };
      await page.click('#contact-form button[type=submit]');
      await page.waitForFunction(() => /Message sent/.test(document.querySelector('#contact-form [data-status]').textContent));
      assert.equal(sent.at(-1).email, 'sam@example.com');
      assert.equal(sent.at(-1).Item, 'Organic Cotton Hoodie, White, X-Large');
      await open(page, 'index.html?item=%3Cscript%3E&color=red#contact');
      assert.equal(await page.isVisible('#about'), false, 'unknown values in the address are ignored');
    },

    async 'size finder matches the manufacturer’s 2XL and steps down to Medium'() {
      const page = await visitor();
      await open(page, 'index.html');
      const ask = async (value, unit) => {
        await page.check(`input[name=unit][value=${unit}]`, { force: true });
        await page.fill('#weight', String(value));
        return page.textContent('#finder-result');
      };
      for (const [value, unit, expected] of [[125, 'kg', '2X-Large'], [111, 'kg', '2X-Large'], [105, 'kg', 'X-Large'], [90, 'kg', 'Large'], [70, 'kg', 'Medium'], [175, 'lb', 'Medium'], [176, 'lb', 'Large'], [243, 'lb', '2X-Large']]) {
        assert.equal(await ask(value, unit), `Your size is ${expected}.`, `${value} ${unit}`);
      }
      assert.match(await ask(300, 'lb'), /largest size/);
      assert.match(await ask(100, 'lb'), /smallest size/);
      assert.match(await ask('abc', 'lb'), /as a number/);
    }
  };

  let failed = 0;
  await Promise.all(Object.entries(tests).map(async ([name, test]) => {
    try {
      await test();
      console.log(`ok    ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').slice(0, 6).join('\n      ')}`);
    }
  }));
  if (problems.length) { failed += 1; console.log('FAIL  browser reported:', [...new Set(problems)].join('\n')); }
  await browser.close();
  server.close();
  console.log(failed ? `${failed} failed` : `All ${Object.keys(tests).length} passed`);
  process.exit(failed ? 1 : 0);
})();
