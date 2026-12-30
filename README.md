# Clothing store

A two-product store (T-shirt and hoodie, black or white) hosted on GitHub Pages, with customer accounts on Firebase.

## Changing things

| To change | Edit |
|---|---|
| Brand name, prices, sizes, contact inbox | `site.config.mjs` |
| Photos | `src/photos/`, named like `tee-black-1.png` |
| Page text | `src/pages.mjs` |

Then run `npm install` once and `npm run build`. The finished site is written to `docs/`, which GitHub Pages serves.

## Accounts

`node scripts/setup-backend.mjs` creates the live backend and fills in `firebase.web.json`. The values in that file are public identifiers, not secrets. Until it is filled in, the account pages say accounts are not open yet.

How accounts are protected:

- Google Firebase Authentication stores passwords as salted hashes. This site never stores or logs them.
- An email address must be confirmed before the account works.
- Passwords need 12 characters, enforced by Google. Sign-up and the account page also check them against known breaches, without sending the password.
- `firestore.rules` lets a signed-in, confirmed customer reach their own record and nothing else. Nobody can list accounts.
- Changing a password or email, or deleting an account, asks for the current password again.
- Sign-in ends with the tab, or after 30 idle minutes. "Keep me signed in" lasts 14 days without a visit.
- A strict content policy blocks outside scripts, and pages refuse to load inside other sites.

Links in account emails open Google's own confirmation page, because free Firebase projects can't change that address. `account-action.html` is ready to take over, and adds a breach check to password resets, if the project is upgraded.

Known limits of GitHub Pages: it can't send security headers, and every project under the same `github.io` address shares browser storage. Moving to a custom domain fixes the second.

## Tests

`npm test` runs sign-up, sign-in, reset, deletion, database rules and the contact form against local emulators. It needs Java 25 and Playwright.
