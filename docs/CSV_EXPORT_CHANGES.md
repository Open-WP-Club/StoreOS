# CSV export changes

## Orders CSV (OrdersPage "Export CSV" and bulk export)

Both buttons now use one column set (`src/utils/orderExport.ts`). Compared with the old export:

- Column order: id, date, status, first name, last name, email, phone, total, currency, payment method, items, shipping address (the old one had first/last name before status, no phone/currency/items/address).
- `date` is the raw ISO timestamp from WooCommerce (it used to be a locale-formatted date).
- `total` is the raw number (it used to be a currency-formatted string).
- `items` is `Name xQty | Name xQty`; each part that starts with `=`, `+`, `-`, `@`, tab or CR gets a leading apostrophe.

## Customers CSV

Columns: email, first_name, last_name, company, phone, address_1, address_2, city, postcode, state, country, id, orders_count, total_spent (formatted as before), date_created. Headers are fixed English names so the file can be imported again; the importer ignores id/orders_count/total_spent/date_created.

Cells that start with a formula trigger get the standard leading apostrophe. The importer does not strip it.
