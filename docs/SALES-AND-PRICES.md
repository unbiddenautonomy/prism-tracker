# Roles, sales and prices (0.5.0)

## Three roles

| | Production | Sales | Admin |
|---|---|---|---|
| Home screen | Batches made, Waste / Spill, Today's entries | New sale, Today's sales | Four sections: Production, Inventory, Sales, Reports. Below them: Prices, People, Settings |
| Log batches and waste | Yes | No | Yes |
| Record sales | No | Yes | Yes |
| See or set prices and costs | No | **No, never** | Yes |
| Reports, stock, recipes, people | No | No | Yes |

- "Production" is the old worker role. In the code and the Users tab it is still `worker` (the tab may also say `Production`), so nobody had to log in again.
- The admin's **Production** and **Sales** sections open the very same screens those people see. **Inventory** holds raw material stock and recipes. **Reports** opens the report screen.
- A sales or production person changes or deletes only their own entries from today, the same rule as before.

## A sale

Product, quantity, customer, date, and an optional note. Nothing else.

- The quantity is in the product's **sale unit** (kg unless the admin sets another, such as bag or drum).
- The customer is typed; names already in the sheet are offered to tap. A new name joins the **Customers** tab the first time it is used.
- Sales work offline and are sent like every other entry.
- Sales do not change raw material stock.

## Prices (admin only)

Home → **Prices** has three lists:

- **Products:** sale unit, selling price and manufacture cost, each for one unit. When every material in the recipe has a cost, the screen also writes out what 1 kg really costs in raw materials: the cost of one batch ÷ the kg left after the 10% loss. One tap puts that in the cost box (products sold in kg only). Labour, power and packing are not in it.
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
