# Logins, roles and invites (0.4.0)

> **0.5.0 added a third role, Sales, and renamed Worker to Production in the app.** See [SALES-AND-PRICES.md](SALES-AND-PRICES.md) for what each role sees. **0.7.0** adds the Inventory role (see, add and remove stock), lets one person have several roles, keeps the PIN when those change, and shows on a phone's login screen only the people who have used that phone. Everything below still holds; read "worker" as the production role.

One app, one link. Each phone logs in once and stays logged in. The login decides what the phone shows, and the Google Sheet checks the login on every request, so hiding a button is never the only protection.

## Who can do what

| Action | Worker | Admin |
|---|---|---|
| Log batches, waste and spills | Yes | Yes |
| Change, delete or undo **own** entries from **today** | Yes | Yes |
| Change or delete anyone's entries, any day | No | Yes |
| Today's entries on the phone | Own only | Everyone's |
| Reports | No | Yes |
| See, add or remove raw material stock; alert levels | No | Yes |
| Add, change or delete recipes | No | Yes |
| People: add, rename, change role, switch off, invite, revoke phones | No | Yes |
| Settings | Language, log out, send now | Everything |

There is one admin role. At least one active admin must always exist (the Sheet refuses to remove the last one).

## The pieces

- **Secret key** (the app used to call it the join code). Every request needs it, even the login screen, so strangers can't try PINs against the public link. Invite links carry it, so nobody types it except the admin, once.
- **Users tab:** User ID, Name, Name (Hindi), Role, PIN, Active, Wrong tries, Locked until, Invite code, Invite expires.
- **Phones tab:** one row per phone, found by **Phone ID** (random, made once by the app). Columns added in 0.4.0: Phone ID, User ID, Role, Token, Logged in, Revoked.
- **Entries tab:** three columns added at the end: User ID, Sent by, Phone ID. The first 20 keep their order.
- **Scrambling:** PINs, tokens and invite codes are stored as SHA-256 with a secret kept in the script's properties (`PRISM_SECRET`), not in the Sheet. The weekly backup leaves out PINs, invite codes and the Phones tab.

## Flows

**Admin's first login.** "Set up / repair this sheet" (or the menu item "Make an admin invite code") shows a one-time code. On the admin phone: Connect (sheet link + key) → "I have an invite code" → choose a 6-digit PIN.

**Adding a person.** People → Add a person → Make invite code → Send on WhatsApp. The 6-digit code is all a phone needs: `checkInvite` and `join` are the only actions that work without the key, and a successful `join` returns the key, which the phone stores. A fresh app that knows the Sheet link (the website ships it) opens on the code pad. The link is `<site>/?i=<code>` (`s=<sheet link>` is added only when the admin's phone is on another sheet). In a phone's browser it shows how to install Prism and the code to type, and does **not** use the code up (`app/js/install.js`): a browser, WhatsApp's own browser and the home-screen app can each keep separate storage, so a login made in one is missing in the others. A computer, or the icon, goes straight to the code pad. An invite works once, for 48 hours; a new one replaces the old. A new phone for someone who already has a PIN: **Code for a new phone**; the new phone asks "Enter your PIN" and checks the PIN they have (wrong tries count toward the lock), never changing it. A forgotten PIN: **Forgot PIN: reset code**; it lets them choose a new PIN, and the old one works until then. In the Users tab a reset invite is stored as `reset:<hash>`. The Sheet menu's **Make an admin invite code** is always a reset code, since it is the way back in when no admin phone works.

**Logging in again** (after log out or revoke; 0.8.0): "I already have an account" → type the PIN → "Are you Ravi?" → Yes. "Create account" opens the code pad; there is no sign-up without a code from the admin. **No screen lists names, and `hello` no longer sends any.** `findPin` looks only at people who have used this phone (the phone's own list plus the Sheet's Phones row), so two people with the same PIN, or a lucky guess, can't bring up a stranger's name. A phone nobody has used yet that was connected with the secret key takes an admin's PIN only; everyone else needs a code for a new phone. A phone shared by 4-digit and 6-digit PINs gets an OK key for the short one. Until the 0.8.0 `Code.gs` is deployed, a phone with one known person goes straight in after the PIN, and a shared phone shows its own people's names. Five wrong PINs lock for 15 minutes everyone of that phone whose PIN has that length. Ten wrong invite codes in an hour, from all phones together, pause invites for an hour.

**Admin PIN re-check.** Admin screens (Report, Stock, Recipes, People, admin Settings) ask for the admin's PIN again after 30 minutes without use. This works offline: the phone keeps a SHA-256 of Phone ID + PIN.

**Logging out** sends waiting entries first, and is refused while any can't be sent, so they never go up under the next person's login.

**Revoke / switch off.** The phone's next request gets `login-needed`: it shows the login screen and keeps every entry on the phone. They go up after the next login. Entries the admin sends from a worker's phone keep that worker's name.

## Updates never log anyone out

The login lives in the phone's storage (`prism.session.v1`) and is not touched by app or service worker updates. A login ends only by Log out, Revoke, or the person being switched off (or becoming an admin or no longer being one, which needs a new PIN).

**Phones from before 0.4.0.** They already had a worker name, the sheet link and the key. After the update the app keeps working as that worker straight away (offline too), and at its next sync calls `upgrade`, which logs it in as that worker with no PIN asked. This only works while **Old phones allowed until** (Settings tab, set 14 days ahead by the repair) has not passed, never for an admin, and only for a name in the Users tab. Until that date, phones not yet updated may also still send batches and waste with the key alone, but never stock and never a change to an entry made by someone logged in.

## Sheet actions

| Action | Needs | Who |
|---|---|---|
| `ping`, `hello` | key | any phone |
| `findPin`, `login`, `checkInvite`, `join`, `upgrade` | key | any phone (rules above) |
| `sync`, `logout` | key + token | anyone logged in |
| `report`, `stock`, `setLowStock`, `saveProduct`, `deleteProduct`, `listPeople`, `savePerson`, `makeInvite`, `revokePhone` | key + token | admin |

Inside a `sync`, each entry is checked: stock entries only from an admin; a worker's change or delete only for their own entry from today (`not-yours`, `too-old`). Refused entries come back in `rejected` with the reason and never reach the Entries tab; the rest are saved. The Sheet writes Worker and User ID from the login, not from what the phone sent. Every reply carries `me`, so a renamed person or a role change reaches the phone at its next sync.

## Code

| Where | What |
|---|---|
| `google-sheet/server.js` | Users, Phones, tokens, invites, `doPost` routing and role checks, per-entry rules, setup migration |
| `app/js/store.js` | The saved login, Phone ID, own-entries filter, refused entries |
| `app/js/sync.js` | Token on every call, login / join / upgrade / logout, People calls |
| `app/js/lock.js` | The PIN pad and the admin re-check |
| `app/js/screens/who.js` | Connect, log in with a PIN, invite screens |
| `app/js/screens/people.js` | The admin's People screen |
| `app/js/main.js` | Route guards, invite links, reacting to log in / out |
| `dev_server.py` | The pretend sheet with the same rules |
| `tools/sheet-tests/tests.js` | Section 24 tests all of the above |
