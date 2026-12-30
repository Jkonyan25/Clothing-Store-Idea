import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider, applyActionCode, browserSessionPersistence, checkActionCode, confirmPasswordReset,
  connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, indexedDBLocalPersistence, initializeAuth,
  reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, setPersistence,
  signInWithEmailAndPassword, signOut, updatePassword, updateProfile, verifyBeforeUpdateEmail, verifyPasswordResetCode
} from 'firebase/auth';
import {
  connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore, serverTimestamp, setDoc, updateDoc
} from 'firebase/firestore/lite';
import { $, $$, SITE, busy, cleanLine, focusFirstError, isEmail, requireEmail, requireText, setError, setStatus } from './ui.js';
import { checkNewPassword } from './password.js';

const page = document.body.dataset.page;

/* Sign-in lasts until the tab closes, or 14 days without a visit if the
   person ticked "Keep me signed in". Open tabs sign out after 30 idle minutes. */
const IDLE_MS = 30 * 60_000;
const KEEP_MS = 14 * 24 * 60 * 60_000;
const SEEN = 'account-last-active';

/* Joins first and last name so they can be split again reliably. */
const NBSP = '\u00a0';

const MESSAGES = {
  'auth/invalid-credential': 'That email and password don’t match. Try again or reset your password.',
  'auth/user-disabled': 'This account has been turned off. Send a message if you think that’s a mistake.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes, or reset your password.',
  'auth/network-request-failed': 'We couldn’t reach the server. Check your connection and try again.',
  'auth/expired-action-code': 'This link has expired. Ask for a new one.',
  'auth/invalid-action-code': 'This link has already been used or has expired. Ask for a new one.',
  'auth/password-does-not-meet-requirements': 'Use at least 12 characters.',
  'auth/weak-password': 'Use at least 12 characters.',
  'auth/invalid-email': 'Enter a full email address, like name@example.com.'
};
MESSAGES['auth/wrong-password'] = MESSAGES['auth/user-not-found'] = MESSAGES['auth/invalid-credential'];
const explain = (error) => MESSAGES[error?.code] || 'Something went wrong on our side. Try again in a moment.';

if (SITE.firebase && !document.documentElement.classList.contains('framed')) start();

async function start() {
  const app = initializeApp(SITE.firebase);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserSessionPersistence] });
  const db = getFirestore(app);
  if (SITE.emulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const go = (file) => location.replace(new URL(file, SITE.url));
  const linkSettings = { url: new URL('sign-in.html', SITE.url).href };
  const profileOf = (user) => doc(db, 'users', user.uid);

  for (const button of $$('[data-reveal]')) {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.reveal);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(show));
    });
  }

  await auth.authStateReady();
  await watchIdle(auth, go);

  /* Runs a form: check the fields, do the work once, explain any failure. */
  const onSubmit = (form, label, check, work) => form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button[type="submit"]', form);
    if (button.disabled) return;
    setStatus(form, '');
    await busy(button, label, async () => {
      try {
        if (!(await check())) { button.disabled = false; focusFirstError(form); return; }
        await work();
      } catch (error) {
        setStatus(form, explain(error));
      }
    });
  });
  const requirePassword = (input) => setError(input, input.value ? '' : 'Enter your password.');
  const newPassword = async (input, email) => setError(input, await checkNewPassword(input.value, email, SITE.brand));

  const pages = {
    register() {
      if (auth.currentUser) return go(auth.currentUser.emailVerified ? 'account.html' : 'verify-email.html');
      const form = $('#register-form');
      const [first, last, email, password] = ['first-name', 'last-name', 'email', 'password'].map((id) => document.getElementById(id));
      onSubmit(form, 'Creating account', async () => {
        const valid = [requireText(first, 'Enter your first name.'), requireText(last, 'Enter your last name.'), requireEmail(email)];
        return (await newPassword(password, email.value)) && valid.every(Boolean);
      }, async () => {
        const address = email.value.trim();
        try {
          await setPersistence(auth, browserSessionPersistence);
          const { user } = await createUserWithEmailAndPassword(auth, address, password.value);
          await updateProfile(user, { displayName: `${cleanLine(first.value)}${NBSP}${cleanLine(last.value)}` });
          await sendEmailVerification(user, linkSettings);
        } catch (error) {
          /* Same next screen either way, so this form doesn't reveal who has an
             account. The real owner gets a reset link and can get back in. */
          if (error.code !== 'auth/email-already-in-use') throw error;
          await sendPasswordResetEmail(auth, address, linkSettings).catch(() => {});
        }
        password.value = '';
        sessionStorage.setItem('pending-email', address);
        go('verify-email.html');
      });
    },

    'sign-in'() {
      if (auth.currentUser) return go(auth.currentUser.emailVerified ? 'account.html' : 'verify-email.html');
      const form = $('#sign-in-form');
      const note = sessionStorage.getItem('sign-in-note');
      if (note) { setStatus(form, note, 'success'); sessionStorage.removeItem('sign-in-note'); }
      const [email, password, keep] = ['email', 'password', 'keep'].map((id) => document.getElementById(id));
      onSubmit(form, 'Signing in', () => [requireEmail(email), requirePassword(password)].every(Boolean), async () => {
        await setPersistence(auth, keep.checked ? indexedDBLocalPersistence : browserSessionPersistence);
        const { user } = await signInWithEmailAndPassword(auth, email.value.trim(), password.value);
        password.value = '';
        markActive();
        go(user.emailVerified ? 'account.html' : 'verify-email.html');
      });
    },

    'forgot-password'() {
      const form = $('#forgot-form');
      const email = $('#email');
      onSubmit(form, 'Sending', () => requireEmail(email), async () => {
        try {
          await sendPasswordResetEmail(auth, email.value.trim(), linkSettings);
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
        }
        setStatus(form, 'If there’s an account for that address, a reset link is on its way. It can take a few minutes.', 'success');
      });
    },

    'verify-email'() {
      const user = auth.currentUser;
      const card = $('.card');
      const address = user?.email || sessionStorage.getItem('pending-email');
      if (user?.emailVerified) return go('account.html');
      if (address && isEmail(address)) $('#verify-address').textContent = address;
      if (!user) return;
      $('#verify-actions').hidden = false;
      const check = async (asked) => {
        try {
          await user.reload();
          if (auth.currentUser.emailVerified) {
            await auth.currentUser.getIdToken(true);
            return go('account.html');
          }
          if (asked) setStatus(card, 'Not confirmed yet. Open the link in the email, then try again.');
        } catch (error) {
          if (asked) setStatus(card, explain(error));
        }
      };
      $('#verify-done').addEventListener('click', () => check(true));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(false); });
      $('#verify-switch').addEventListener('click', async (event) => {
        event.preventDefault();
        await signOut(auth);
        sessionStorage.removeItem('pending-email');
        go('sign-in.html');
      });
      const resend = $('#verify-resend');
      resend.addEventListener('click', async () => {
        resend.disabled = true;
        try {
          await sendEmailVerification(user, linkSettings);
          setStatus(card, 'Sent. The newest link is the one that works.', 'success');
          setTimeout(() => { resend.disabled = false; }, 60_000);
        } catch (error) {
          setStatus(card, explain(error));
          resend.disabled = false;
        }
      });
    },

    async 'account-action'() {
      const card = $('.card');
      const query = new URLSearchParams(location.search);
      const mode = query.get('mode');
      const code = query.get('oobCode');
      /* Take the one-time code out of the address bar and browser history. */
      history.replaceState(null, '', location.pathname);
      const show = (title, text) => { $('#action-title').textContent = title; $('#action-text').textContent = text; };
      const finish = (title, text) => { show(title, text); $('#action-form').hidden = true; $('#action-next').hidden = false; };
      const form = $('#action-form');
      const current = $('#current-password');
      const next = $('#new-password');

      try {
        if (!code) throw { code: 'auth/invalid-action-code' };

        if (mode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, code);
          show('Choose a new password', `For ${email}.`);
          $('#action-new').hidden = false;
          $('#action-submit').textContent = 'Save password';
          form.hidden = false;
          onSubmit(form, 'Saving', () => newPassword(next, email), async () => {
            await confirmPasswordReset(auth, code, next.value);
            next.value = '';
            await signOut(auth);
            finish('Password changed', 'You’ve been signed out everywhere else. Sign in with your new password.');
          });
          return;
        }

        const info = await checkActionCode(auth, code);
        if (mode === 'verifyEmail' || mode === 'verifyAndChangeEmail') {
          /* Ask for the password before confirming. Otherwise someone could sign
             up with your address and have you activate their account for them. */
          const changing = mode === 'verifyAndChangeEmail';
          const signInAs = changing ? info.data.previousEmail : info.data.email;
          const known = auth.currentUser?.email === signInAs;
          show(changing ? 'Confirm your new email' : 'Confirm your email',
            known ? `${info.data.email}` : `${info.data.email}. Enter the password for this account to finish. If you didn’t ask for this, close this page.`);
          $('#action-current').hidden = known;
          $('#action-submit').textContent = 'Confirm';
          form.hidden = false;
          onSubmit(form, 'Confirming', () => known || requirePassword(current), async () => {
            if (!known) {
              await setPersistence(auth, browserSessionPersistence);
              await signInWithEmailAndPassword(auth, signInAs, current.value);
              current.value = '';
            }
            await applyActionCode(auth, code);
            sessionStorage.removeItem('pending-email');
            if (changing) {
              await signOut(auth);
              return finish('Email changed', 'Sign in with your new email address.');
            }
            await auth.currentUser.reload();
            await auth.currentUser.getIdToken(true);
            markActive();
            go('account.html');
          });
          return;
        }

        if (mode === 'recoverEmail') {
          show('Undo the email change?', `Your sign-in email will go back to ${info.data.email}.`);
          $('#action-submit').textContent = 'Undo the change';
          form.hidden = false;
          onSubmit(form, 'Undoing', () => true, async () => {
            await applyActionCode(auth, code);
            await sendPasswordResetEmail(auth, info.data.email, linkSettings);
            await signOut(auth);
            finish('Email restored', 'We also sent you a password reset link. Use it now if you didn’t make that change.');
          });
          return;
        }
        throw { code: 'auth/invalid-action-code' };
      } catch (error) {
        show('This link didn’t work', '');
        setStatus(card, explain(error));
        $('#action-next').hidden = false;
      }
    },

    async account() {
      const user = auth.currentUser;
      if (!user) return go('sign-in.html');
      if (!user.emailVerified) return go('verify-email.html');
      const form = $('#profile-form');
      const [first, last, tee, hoodie] = ['first-name', 'last-name', 'tee-size', 'hoodie-size'].map((id) => document.getElementById(id));
      const reauthenticate = (password) => reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));

      $('#account-email').textContent = user.email;
      $('#sign-out').addEventListener('click', async () => { await signOut(auth); go('sign-in.html'); });

      const [firstName = '', lastName = ''] = (user.displayName || '').split(NBSP);
      let saved = null;
      try {
        saved = (await getDoc(profileOf(user))).data() || null;
        if (!saved && firstName && lastName) {
          saved = { firstName, lastName, teeSize: '', hoodieSize: '' };
          await setDoc(profileOf(user), { ...saved, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        }
      } catch {
        setStatus(form, 'We couldn’t load your saved details. Refresh the page to try again.');
        $('button[type="submit"]', form).disabled = true;
      }
      first.value = saved?.firstName || firstName;
      last.value = saved?.lastName || lastName;
      tee.value = saved?.teeSize || '';
      hoodie.value = saved?.hoodieSize || '';
      $('#account-loading').hidden = true;
      $('#account').hidden = false;

      onSubmit(form, 'Saving', () => [requireText(first, 'Enter your first name.'), requireText(last, 'Enter your last name.')].every(Boolean), async () => {
        const data = {
          firstName: cleanLine(first.value), lastName: cleanLine(last.value),
          teeSize: tee.value, hoodieSize: hoodie.value, updatedAt: serverTimestamp()
        };
        if (saved) await updateDoc(profileOf(user), data);
        else await setDoc(profileOf(user), { ...data, createdAt: serverTimestamp() });
        saved = data;
        setStatus(form, 'Details saved.', 'success');
      });

      const pwCurrent = $('#pw-current');
      const pwNew = $('#pw-new');
      onSubmit($('#password-form'), 'Changing', async () => {
        const ok = requirePassword(pwCurrent);
        if (pwNew.value && pwNew.value === pwCurrent.value) return setError(pwNew, 'Choose a password you’re not already using.');
        return (await newPassword(pwNew, user.email)) && ok;
      }, async () => {
        await reauthenticate(pwCurrent.value);
        await updatePassword(user, pwNew.value);
        pwCurrent.value = pwNew.value = '';
        setStatus($('#password-form'), 'Password changed.', 'success');
      });

      const newEmail = $('#new-email');
      const emailPassword = $('#email-password');
      onSubmit($('#email-form'), 'Sending', () => [requireEmail(newEmail), requirePassword(emailPassword)].every(Boolean), async () => {
        await reauthenticate(emailPassword.value);
        emailPassword.value = '';
        try {
          await verifyBeforeUpdateEmail(user, newEmail.value.trim(), linkSettings);
        } catch (error) {
          if (error.code !== 'auth/email-already-in-use') throw error;
        }
        setStatus($('#email-form'), `Check ${newEmail.value.trim()} for a link to confirm the change.`, 'success');
      });

      const deletePassword = $('#delete-password');
      onSubmit($('#delete-form'), 'Deleting', () => requirePassword(deletePassword), async () => {
        await reauthenticate(deletePassword.value);
        await deleteDoc(profileOf(user));
        await deleteUser(user);
        sessionStorage.setItem('sign-in-note', 'Your account and saved details were deleted.');
        go('sign-in.html');
      });
    }
  };
  await pages[page]?.();
}

function markActive() {
  localStorage.setItem(SEEN, String(Date.now()));
}

async function watchIdle(auth, go) {
  const last = Number(localStorage.getItem(SEEN)) || 0;
  if (auth.currentUser && last && Date.now() - last > KEEP_MS) await signOut(auth);
  if (!auth.currentUser) return;
  markActive();
  let written = Date.now();
  const touch = () => {
    if (Date.now() - written < 10_000) return;
    written = Date.now();
    markActive();
  };
  for (const type of ['pointerdown', 'keydown', 'scroll']) addEventListener(type, touch, { passive: true });
  setInterval(async () => {
    if (!auth.currentUser || Date.now() - Number(localStorage.getItem(SEEN)) < IDLE_MS) return;
    await signOut(auth);
    sessionStorage.setItem('sign-in-note', 'You were signed out after 30 minutes without activity.');
    go('sign-in.html');
  }, 30_000);
}
