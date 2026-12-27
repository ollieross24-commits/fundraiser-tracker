# Fundraiser tracker

A small web app for a team or club fundraiser: who sold what, how much money has come in, and
how close you are to the goal.

It has no accounts and no tracking, and your records are never sent to a server. They stay in
the browser on your device.

| Sales | Money | Setup | Summary |
| --- | --- | --- | --- |
| ![Record a sale screen](docs/sales.png) | ![Money collected screen](docs/money.png) | ![Setup screen](docs/setup.png) | ![Summary screen](docs/summary.png) |

All names, items and amounts in these pictures are made up.

## Using it

1. **Setup.** Add a fundraiser name and a goal if you want. Add sellers (first names or
   initials) and the items for sale with their prices.
2. **Sales.** Pick the seller and the item, type the quantity and press *Add sale*. A sale
   keeps the price it was made at, even if you change the item's price later.
3. **Money.** When a seller hands in money, record it. Each seller shows what they sold, what
   has been collected and what they still owe. You cannot enter more than they owe.
4. **Summary.** Print it, or download CSV files for a spreadsheet.
5. **Backup.** Press *Save backup file* often and keep the file somewhere safe.
   *Restore from backup* replaces what is on the device, after you confirm.

Progress to the goal counts money **collected**. Sales not yet paid for are shown separately.

To fix a wrong sale or payment, delete it and add it again. *Undo* works straight after a
delete. A seller or item with sales cannot be removed until those are deleted.

To keep it like an app, use your browser's *Add to Home Screen*. After the first visit it also
works without the internet.

## Setup

There is no build step.

Run it on your own computer (needs [Node.js](https://nodejs.org) 22 or newer):

```sh
npm start
```

Then open <http://localhost:8080/>.

### Hosting on GitHub Pages

In the repository, go to *Settings > Pages*, choose *Deploy from a branch*, then `main` and
`/ (root)`. Open the `https://` address that GitHub shows you.

## Privacy

- Sellers' names, sales and money are stored in your browser only. Nothing is uploaded.
- The app loads files only from its own address. The web host can see ordinary visit logs.
- Backup files, CSV files and printouts are not encrypted and hold names and amounts. Look
  after them.
- Sellers may be children. Use first names or initials, and do not add contact details.

## Tests

```sh
npm ci
npx playwright install chromium   # first time only
npm test                          # logic tests
npm run test:e2e                  # browser tests at phone size
npm run screenshots               # remakes docs/*.png
```

## Limitations

- **This is a tally, not accounting.** It does not take payments, and it cannot prove that money
  was or was not handed in. Count the cash and give receipts as your group requires.
- One device only. There is no sync, and no way to merge two people's records.
- Clearing the browser's data deletes the records. Save backups.
- Safari may delete data for sites that are not added to the Home Screen.
- Other web pages served from the same address (for example other GitHub Pages projects of the
  same account) could read the stored records.
- No passwords. Anyone using the device can see and change everything.
- One fundraiser at a time. To start another, save a backup, then clear the site's data.
- Buyers are not recorded, so it is not an order or delivery list.
- Sales and payments cannot be edited, only deleted and added again.
- Money is shown with a `$` sign and two decimal places. No other currency formats.
- Not tested on physical phones, with real touch, in Safari or Firefox, with a screen reader,
  or on a paper printer. CSV files have not been opened in real spreadsheet programs. Browser
  tests use Chromium's phone emulation.
- English only.
- Limits: 200 sellers, 100 items, 5,000 sales, 5,000 payments; names up to 60 characters;
  quantity 1 to 999; price up to $10,000; goal or one payment up to $1,000,000.

## License

[MIT](LICENSE). The app ships no third-party code; see [THIRD_PARTY.md](THIRD_PARTY.md) for the
development tools.
