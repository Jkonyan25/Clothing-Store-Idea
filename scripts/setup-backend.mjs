/* Creates and secures the live account backend, then rebuilds the site.
   Needs `gcloud auth login` first. Safe to run again: it picks up where it was.

     node scripts/setup-backend.mjs [project-id]                               */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import site from '../site.config.mjs';

const OUTPUT = 'firebase.web.json';
const existing = JSON.parse(await readFile(OUTPUT, 'utf8'));
const project = process.argv[2] || existing?.projectId || `clothing-store-${randomBytes(3).toString('hex')}`;
const origin = new URL(site.url);
const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim();

async function call(method, url, body, { quota = true, allow = [] } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(quota && { 'x-goog-user-project': project }) },
      body: body && JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok || allow.includes(response.status)) return { ok: response.ok, status: response.status, data };
    const text = JSON.stringify(data.error || data);
    if (/Tos Not Accepted/i.test(text)) {
      throw new Error('This Google account has not accepted the Firebase terms yet. Accept them at https://console.firebase.google.com/?forceCheckTos=true and run this again.');
    }
    if (/terms of service/i.test(text)) {
      throw new Error('This Google account has not accepted the Google Cloud terms yet. Accept them at https://console.developers.google.com/terms/cloud and run this again.');
    }
    /* Newly enabled services take a little while to answer. */
    if (attempt < 8 && (response.status >= 500 || response.status === 429 || /SERVICE_DISABLED|has not been used|USER_PROJECT_DENIED/.test(text))) {
      await sleep(5000);
      continue;
    }
    throw new Error(`${method} ${url} answered ${response.status}: ${text.slice(0, 600)}`);
  }
}
async function wait(base, operation, options) {
  while (!operation.done) {
    await sleep(2000);
    operation = (await call('GET', `${base}/${operation.name}`, null, options)).data;
  }
  if (operation.error) throw new Error(operation.error.message);
  return operation.response;
}
const step = (text) => console.log(`- ${text}`);

step(`Project ${project}`);
const manager = 'https://cloudresourcemanager.googleapis.com/v3';
const found = await call('GET', `${manager}/projects/${project}`, null, { quota: false, allow: [403, 404] });
if (!found.ok) {
  await wait(manager, (await call('POST', `${manager}/projects`, { projectId: project, displayName: 'Clothing Store' }, { quota: false })).data, { quota: false });
}

step('Turning on the services it needs');
const usage = 'https://serviceusage.googleapis.com/v1';
await wait(usage, (await call('POST', `${usage}/projects/${project}/services:batchEnable`, {
  serviceIds: ['firebase', 'identitytoolkit', 'securetoken', 'firestore', 'firebaserules', 'apikeys'].map((s) => `${s}.googleapis.com`)
}, { quota: false })).data, { quota: false });

step('Adding Firebase');
const firebase = 'https://firebase.googleapis.com/v1beta1';
if (!(await call('GET', `${firebase}/projects/${project}`, null, { allow: [403, 404] })).ok) {
  const added = await call('POST', `${firebase}/projects/${project}:addFirebase`, {}, { allow: [403, 409] });
  /* Google answers a bare 403 when the account hasn't accepted Firebase's terms. */
  if (added.status === 403) {
    throw new Error(`Open https://console.firebase.google.com, choose "Add Firebase to Google Cloud project", pick ${project}, accept the terms, then run this again.`);
  }
  if (added.ok) await wait(firebase, added.data);
}

let app = (await call('GET', `${firebase}/projects/${project}/webApps`)).data.apps?.[0];
app ??= await wait(firebase, (await call('POST', `${firebase}/projects/${project}/webApps`, { displayName: 'Store website' })).data);
const web = (await call('GET', `${firebase}/projects/${project}/webApps/${app.appId}/config`)).data;

step('Turning on email and password sign-up');
await wait(firebase, (await call('POST', 'https://firebase.googleapis.com/v1alpha/firebase:provisionFirebaseApp', {
  appNamespace: app.appId, parent: `projects/${project}`, webInput: {},
  firebaseAuthInput: { emailAuthProviderMode: 'PROVIDER_ENABLED' }
})).data);

step('Locking down sign-up: site address, hidden accounts, 12-character minimum');
const config = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
await call('PATCH', `${config}?updateMask=signIn.email,emailPrivacyConfig,authorizedDomains`, {
  signIn: { email: { enabled: true, passwordRequired: true } },
  emailPrivacyConfig: { enableImprovedEmailPrivacy: true },
  authorizedDomains: [origin.hostname, `${project}.firebaseapp.com`]
});
await call('PATCH', `${config}?updateMask=passwordPolicyConfig`, {
  passwordPolicyConfig: {
    passwordPolicyEnforcementState: 'ENFORCE', forceUpgradeOnSignin: true,
    passwordPolicyVersions: [{ customStrengthOptions: { minPasswordLength: 12, maxPasswordLength: 128 } }]
  }
});
/* Free projects may not change where email links point. Then they open Google's
   own confirmation page first and return to the store's sign-in page. */
const links = await call('PATCH', `${config}?updateMask=notification.sendEmail.callbackUri`, {
  notification: { sendEmail: { callbackUri: new URL('account-action.html', site.url).href } }
}, { allow: [400] });
if (!links.ok) step(`Email links will use Google's own page (${links.data.error?.message})`);

step('Creating the database');
const firestore = 'https://firestore.googleapis.com/v1';
const database = await call('POST', `${firestore}/projects/${project}/databases?databaseId=(default)`,
  { type: 'FIRESTORE_NATIVE', locationId: 'us-west2', deleteProtectionState: 'DELETE_PROTECTION_ENABLED' }, { allow: [409] });
if (database.ok) await wait(firestore, database.data);

step('Publishing the access rules');
const rules = `https://firebaserules.googleapis.com/v1/projects/${project}`;
const ruleset = (await call('POST', `${rules}/rulesets`, {
  source: { files: [{ name: 'firestore.rules', content: await readFile('firestore.rules', 'utf8') }] }
})).data.name;
const release = { name: `projects/${project}/releases/cloud.firestore`, rulesetName: ruleset };
const released = await call('POST', `${rules}/releases`, release, { allow: [409] });
if (!released.ok) await call('PATCH', `${rules}/releases/cloud.firestore`, { release });

step('Limiting the public web key to this site');
const keysApi = 'https://apikeys.googleapis.com/v2';
const keys = (await call('GET', `${keysApi}/projects/${project}/locations/global/keys`)).data.keys || [];
for (const key of keys) {
  const { keyString } = (await call('GET', `${keysApi}/${key.name}/keyString`)).data;
  if (keyString !== web.apiKey) continue;
  await wait(keysApi, (await call('PATCH', `${keysApi}/${key.name}?updateMask=restrictions`, {
    restrictions: {
      browserKeyRestrictions: { allowedReferrers: [`${origin.origin}/*`, `https://${project}.firebaseapp.com/*`] },
      apiTargets: ['identitytoolkit', 'securetoken', 'firestore'].map((s) => ({ service: `${s}.googleapis.com` }))
    }
  })).data);
}

await writeFile(OUTPUT, `${JSON.stringify({ apiKey: web.apiKey, authDomain: web.authDomain, projectId: web.projectId, appId: web.appId }, null, 2)}\n`);
execFileSync('node', ['build.mjs'], { stdio: 'inherit' });
console.log('Done. Commit firebase.web.json and docs/ to switch accounts on.');
