# Roles, sales and prices (0.5.0; Inventory, and several roles for one person, 0.7.0)

## The roles

The table shows the first three. **Inventory (0.7.0)** is the fourth: raw material stock and finished products, add or remove, nothing else.

| | Production | Sales | Admin |
|---|---|---|---|
| Home screen | Batches made, Waste / Spill, Today's entries | New sale, Today's sales | Six sections: Production, Inventory, Recipes, Sales, Reports, Planning. Below them: Prices, People, Settings |
| Log batches and waste | Yes | No | Yes |
| Record sales | No | Yes | Yes |
| See or set prices and costs | No | **No, never** | Yes |
| Reports, stock, recipes, people | No | No | Yes |

- "Production" is the old worker role. In the code and the Users tab it is still `worker` (the tab may also say `Production`), so nobody had to log in again.
- The admin's **Production** and **Sales** sections open the very same screens those people see. **Inventory** holds raw material stock and finished products. **Recipes** is its own section, admin only. **Reports** opens the report screen.
- **One person can have Production, Sales and Inventory in any mix (0.7.0).** In People, tap each; the Users tab then says for example `worker+sales+inventory` (typing `Production, Sales` there works too). Their home shows the buttons of each. Admin stands alone, because it opens everything. Adding or removing Production, Sales or Inventory never logs anyone out: the PIN stays and the phone changes at its next sync. Only becoming (or no longer being) an admin needs a new PIN. The app refuses to save Inventory or a mix while the Sheet script is older than 0.7.0, which would turn it into plain Production.
- **Nobody is shown that anything outside their own screens exists.** See "What a login must never show" below.
- A sales or production person changes or deletes only their own entries from today, the same rule as before.

## What a login must never show

A rule from the owner: no user should know that anything outside their view exists. For every new screen, message or Sheet reply, check that someone without that role never meets it.

- No role name on the home of a production or sales login, and no "only the admin can do this" messages. An address they may not open goes to their home without a word.
- Words a worker sees don't mention stock, reports, prices, recipes, the Google Sheet or the other role. The admin may get a fuller version of the same message (`saleOldSheet` / `saleWaiting`, `stErr…` / `stErrUser`).
- The Sheet sends each login only what it needs (`configFor_` in `server.js`): production gets recipes and materials without alert levels; inventory gets materials with alert levels and product names, no recipes; sales gets product names only; none gets worker names or warnings. Stock numbers for anyone but the admin say only what came in, went out and is left (`inOutOnly()`), not batches, waste or sales.
- The login screen of a phone lists only the people who have used that phone (`knownPeople()` in `store.js`). Someone else comes in with a 6-digit code. Typing the secret key shows everyone again.
- `tools/update-test/roles.js` checks all of this in a real browser.

## Finished products (0.7.0)

Inventory → **Finished products**: kg of every product on hand. `computeFinished()` in `report.js`:

**left = made (the kg entered) + added by hand − sold − spoiled − removed by hand**

- A spoiled batch comes off only if it was recorded as made. Batch size is today's batch note, as in the reports.
- Sales come off only when the product's sale unit is kg. Sales in another unit are shown to the admin as not taken off.
- Adding or removing by hand is a normal stock entry with a **Product** and no **Material**, so raw material never moves.
- **Opening count:** an Entries row of type `Stock in` with the product, the kg (0 is fine) and `Opening count` in **Entered as**. Counting starts at that row's date and time, and anything earlier is left out. Without one, everything recorded counts.
- **Finished Stock tab:** the same numbers in the Sheet, one row per product. Typing kg over **Left now** saves an `Opening count` row in Entries dated that second (`onEdit` → `saveTypedCounts_()`), so counting starts again from the typed number. Words, a blank or a number below 0 are put back. Editing Entries, Sales or Recipes by hand refreshes the tab too. `onEdit` is a simple trigger: it works once the script is pasted, with no set-up, but it can't email.
- Only the admin sets low stock alerts (raw materials only, for now); the alert email goes to the owner.

## A sale

Product, quantity, customer, date, and an optional note. Nothing else.

- The quantity is in the product's **sale unit** (kg unless the admin sets another, such as bag or drum).
- The customer is typed; names already in the sheet are offered to tap. A new name joins the **Customers** tab the first time it is used.
- Sales work offline and are sent like every other entry.
- Sales do not change raw material stock.

## Prices (admin only)

Home → **Prices** has three lists:

- **Products:** sale unit, selling price and manufacture cost, each for one unit. When every material in the recipe has a cost, the screen also writes out what 1 kg really costs in raw materials: the recipe cost of one batch ÷ 0.9 (10% is lost while making) ÷ the kg one batch makes. One tap puts that in the cost box (products sold in kg only). Labour, power and packing are not in it.
- **Raw materials:** cost for one unit.
- **Customers:** add, rename or delete a customer, and give them their own price for any product. Each box starts with the normal selling price; only a price that differs is kept as the customer's own, so the others keep following the normal price.

**Which price a sale gets:** the customer's own price for that product if there is one, else the product's selling price, else empty. The Sheet writes Price and Amount into the **Sales** tab when the sale arrives. Changing a sale's quantity or date later keeps the price it was sold at; changing its product or customer looks the price up again. Changing a price never rewrites past sales.

**How prices stay hidden.** The phone of a sales person never receives a price: the `prices`, `savePrice`, `saveCustomer` and `deleteCustomer` actions are admin-only in the Sheet, and a sync reply carries only customer names and sale units. The sale the phone sends has no price field; the Sheet fills it in.

## Sheet tabs added

| Tab | Columns |
|---|---|
| Sales | Date, Time, Product, Qty, Unit, Customer, Note, Sold by, Phone, Status, Price, Amount, Entry ID, Created, Updated, User ID, Sent by, Phone ID |
| Prices | Kind (Product or Material), Name, Unit, Selling price, Cost |
| Customers | Customer |
| Customer Prices | Customer, Product, Price |

All four go into the weekly backup email. Sales are kept out of the Entries tab on purpose, so production reports and stock never count them.

## App older or newer than the Sheet script

Sales need the Sheet script from 0.5.0. If the app is newer than the script, sales stay on the phone (the screen says so) and are sent once the script is updated. An older script would have filed a sale as a batch, so the app never sends one to it.

## Not built yet

- Sales in the reports (the Reports section is where they will go).
- Finished goods in stock (batches made minus sales). The app knows how many kg one batch makes and the 10% loss (`batchYield()` in `app/js/recipes.js`), so this can now be built.
- "Today's sales" shows the sales recorded on that phone. The full list is the Sales tab.

## Code

| Where | What |
|---|---|
| `google-sheet/server.js` | "sales and prices" section: `upsertSales_`, `prices_`, `savePrice_`, `saveCustomer_`, `deleteCustomer_`, `salesLists_`; `roleOf_`; the `wrong-role` rule in `refuseEntry_` |
| `app/js/screens/home.js` | The three homes and the admin's sections |
| `app/js/screens/sale.js` | New sale and Today's sales |
| `app/js/screens/prices.js` | The admin's Prices screen |
| `app/js/store.js` | `role()`, the customer list cache, `sheetTakesSales()` |
| `dev_server.py` | The pretend sheet with the same rules, plus a "Sales 1" login (PIN 3333) |
| `tools/sheet-tests/tests.js` | The checks after "a sales login" |
