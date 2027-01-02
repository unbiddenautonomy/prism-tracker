# Putting Prism on the phones

Prism goes on a free Cloudflare website. Phones save it to their home screen and open it like an app. No app stores.

Everyone uses the same **Prism** app and the same link. What each person sees depends on who is logged in on that phone:

- **Workers:** Batches made, Waste / Spill, Today's entries (their own), and Settings.
- **Admin:** all of that, plus **Report**, **Raw material stock**, **Recipes** and **People**.

Each phone logs in once and stays logged in, including through app updates. Nobody signs themselves up: the admin adds each person and sends them an **invite link** on WhatsApp. The link sets the phone up and lets the person choose their own PIN.

**Before you start:** set up the Google Sheet ([google-sheet/SETUP.md](google-sheet/SETUP.md)) and put your **real recipes** in its **Recipes** tab.

The website never contains recipes, names, PINs or the secret key. Phones get the recipes from the Sheet after logging in.

---

## A. Put the app online (once, about 10 minutes)

1. **Make the upload file.** In Terminal, in the PrismApp folder:
   ```bash
   python3 tools/make_website.py
   ```
   This creates **`prism-website.zip`** in the PrismApp folder.
2. **Create a free Cloudflare account** at **dash.cloudflare.com/sign-up** and confirm your email.
3. **Start the upload:** in the Cloudflare dashboard, open **Workers & Pages** → **Create application** → **Get started** → **Drag and drop your files**.
4. **Pick a project name,** for example `prism-tracker`. Your link looks like **`https://prism-tracker.<your-account>.workers.dev`**.
   **Your link:** https://prism-tracker.unbidden.workers.dev (admins: https://prism-tracker.unbidden.workers.dev/admin)
5. **Upload:** drag **`prism-website.zip`** into the upload box → **Deploy site**.
6. **Check it:** open the link on the Mac. You should see the Prism "Who are you?" screen.

**Updating later (automatic, through GitHub):**

The project is in the public GitHub repository **unbiddenautonomy/prism-tracker**. Cloudflare publishes the `site/` folder from it every time a new version is pushed.

1. Rebuild the website copy:
   ```bash
   python3 tools/make_website.py
   ```
2. Save and push:
   ```bash
   git add -A && git commit -m "What changed" && git push
   ```
3. The site updates within a minute or two. Build logs are in Cloudflare: **prism-tracker → Deployments → View build history**.

No more zip uploads.

Nobody has to do anything on the phones, and nobody is logged out. A phone looks for a new version when Prism is opened or comes back to the screen, and every half hour while it stays open. It fetches the whole version in the background, then Prism restarts itself on it: on the home screen after a few seconds without a touch, or while the app is in the background. It never does this in the middle of an entry, a PIN or a form. Recipes, people and prices arrive from the Sheet the same way, when the app is opened and every 15 minutes.

The one thing that does not update by itself is the Sheet's own script (`Code.gs`), which the admin pastes once per change. Phones keep working on the old script in the meantime.

---

## B. The admin phone (do this first)

1. In the Sheet, use the **Prism** menu → **Make an admin invite code**. Write down the 6 digits. (Running **Set up / repair this sheet** also shows one, until the admin has a PIN.)
2. On the admin phone, open the website link. On an iPhone use **Safari** → **Share** → **Add to Home Screen**; on Android use **Chrome** → **⋮** → **Install app**. Open Prism **from the new icon**.
3. Prism opens on **Invite code**. Type the 6 digits, then choose a **6-digit PIN** and type it again. Nobody ever types the long secret key: the Sheet sends it to the phone once the code is right.

You are now logged in as admin. The admin screens ask for this PIN again after 30 minutes without use.

An old **Prism Admin** icon (from before 0.4.0) still opens for now and also asks for a login. You can delete it once the normal Prism icon is set up.

---

## C. Every other phone (a 6-digit code and a PIN, nothing else)

1. On the admin phone: **People** → tap the person (or **Add a person**) → **Make invite code** → **Share** (WhatsApp). The message has the code, the website link and the steps.
2. On the new phone, **install the app first**: iPhone, open the link in **Safari** → **Share** → **Add to Home Screen**; Android, open it in **Chrome** → **⋮** → **Install app**.
3. Open Prism **from the new icon**. It asks for the **Invite code**: type the 6 digits.
4. Choose a PIN and type it again (4 digits for workers, 6 for admins). Done.

Type the code inside the installed app, not in Safari: on an iPhone the home-screen app keeps its own storage, so a setup done in Safari does not carry over. Tapping the link in the message shows these steps with the code, and does not use the code up.

The same steps set up a second phone for the admin: make a **Code for a new phone** for yourself, then type your current PIN on the new phone.

An invite works **once**, for **48 hours**. A new phone: **Code for a new phone** (they type the PIN they already have). A forgotten PIN: **Forgot PIN: reset code** (they choose a new one).

**Phones that already had Prism before 0.4.0** need nothing at all. After the update they log themselves in as the worker they were already set to, with no PIN asked, for the first 14 days after the Sheet script is updated. Send those workers an invite some time later, so they have a PIN for when they next need to log in.

---

## D. What the admin can do

**People:** add a person, change their name or role, switch them off (they are logged out on every phone at once), make invite codes, and **Revoke** a lost phone.

**Raw material stock:**
1. Tap a material.
2. Choose **Add stock** (a delivery arrived) or **Remove stock** (returned, given away, counted less).
3. Enter the amount, in kg or in bags/drums, and tap the big button.
4. Under **Low stock alert**, enter the amount at which you want a warning, then tap **Save alert**. This needs internet.

**Recipes:**
1. Tap a product to change what **one batch** uses, or **Add a product**.
2. Fill in the amount of each raw material for a single batch; leave the ones it doesn't use empty.
3. **Save product**. Workers see it within about 15 minutes, or straight away when they next open the app.

Removing a product only stops workers seeing it — everything already recorded keeps its amounts. This needs internet, because recipes live in the Sheet.

---

## Safety

- **What's on the website:** only the app's screens, the raw material codes and the Sheet link. No recipes, no names, no PINs, no secret key. Without the key, someone who finds the link sees an empty app that can't send or read anything. The website also asks search engines to stay away, so the link has to be shared to be found.
- **Secret key:** every request needs it except using an invite code, so strangers can't try PINs. Nobody types it: a correct 6-digit code makes the Sheet send it to that phone. Codes work once, for 48 hours, and 10 wrong codes an hour across all phones pauses invites.
  - **If it leaks:** change **Secret key** in the Sheet's **Settings** tab. Every phone then needs a new invite link.
- **Logins:** the Sheet checks every request. A worker's phone cannot add stock, change recipes or alert levels, see reports, or change someone else's entries, whatever is done to the phone.
- **PINs:** each person chooses their own; the Sheet keeps only a scrambled copy. Five wrong PINs lock that person for 15 minutes (the admin can clear **Locked until** in the **Users** tab).
- **A lost phone:** **People** → the person → **Revoke** next to that phone. It is logged out at its next sync. Entries still waiting on it are kept and go up after the next login.

## If something's off

- **No "Install app" option:** use **⋮ → Add to Home screen**.
- **iPhone:** "Add to Home Screen" only appears in **Safari's Share** menu (and in some other browsers on newer iPhones).
- **"Sheet problem · tell your supervisor":** the key is wrong or the Sheet's columns were changed. Entries wait safely on the phone until it's fixed.
- **"Not accepted" on an entry:** the Sheet refused it, and says why (for example, an older entry only the admin can change).
- **Login says "needs the new script":** the Sheet is still on a script older than 0.4.0. Paste the new `Code.gs` and deploy a new version.
- **Products missing:** the phone isn't logged in yet, or the Recipes tab is empty.

## Why the website has no recipes

Every file on a website can be downloaded by anyone who has the address, and a recipe is the one thing in Prism worth stealing. So the published copy never contains the recipes, the worker names or the secret key — and there is no switch to put them there.

Phones get the recipes from the Google Sheet after logging in, and products are added and changed in **Recipes** on the admin's phone. Nothing about the recipes is ever part of an upload, so there is no build step to get wrong.
