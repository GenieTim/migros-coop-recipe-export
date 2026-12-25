const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { after, afterEach, before, beforeEach, test } = require("node:test");

const BelegExporter = require("../bin/run");

const RECEIPT = fs.readFileSync(path.join(__dirname, "fixtures", "receipt.txt"));

// Local stand-ins for the shop pages, with the elements the exporter relies on
function migrosPage(page) {
  return `<!DOCTYPE html>
<input id="ref-dateFrom" min="2023-01-01"><input id="ref-dateTo" max="2023-12-31">
<input type="checkbox" name="checkbox-all">
<input type="button" class="btn" value="Excel-Liste (CSV) exportieren"
  onclick="document.querySelector('[name=checkbox-all]').checked && document.querySelector('#csv').click()">
<a id="csv" href="/export.csv?page=${page}" download></a>
<ul class="pagination is-cumulus">
  ${page === 1 ? '<li><a class="page next" href="/migros?page=2">next</a></li>' : ""}
</ul>`;
}

const COOP_PAGE = `<!DOCTYPE html>
<div class="order__item-link-wrapper">
  <a href="/receipt.pdf" download><i class="icon-document">PDF</i></a>
</div>`;

const requests = [];
let exporter;
let rootDir;
let server;

before(async () => {
  server = http.createServer((request, response) => {
    requests.push(request.url);
    const url = new URL(request.url, "http://localhost");
    const page = Number(url.searchParams.get("page") || 1);
    const download = (name, content) => {
      response.setHeader("Content-Type", "application/octet-stream");
      response.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      response.end(content);
    };
    if (url.pathname === "/export.csv") {
      download("export.csv", `Datum;Artikel;Umsatz\n01.11.2023;Page ${page};1\n`);
    } else if (url.pathname === "/receipt.pdf") {
      download("receipt.pdf", RECEIPT);
    } else {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(url.pathname === "/coop" ? COOP_PAGE : migrosPage(page));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // the receipt parser is started by the exporter: let it use the stub of tika
  process.env.PYTHONPATH = path.join(__dirname, "stubs");
});

after(() => server.close());

beforeEach(() => {
  requests.length = 0;
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "beleg-exporter-"));
  const origin = `http://127.0.0.1:${server.address().port}`;
  exporter = new BelegExporter({
    confirm: async () => true,
    coopUrl: `${origin}/coop`,
    launchOptions: {
      // the Chrome sandbox is not available on GitHub's Ubuntu runners
      args: process.env.CI ? ["--no-sandbox"] : [],
      headless: true,
      userDataDir: path.join(rootDir, "user_data"),
    },
    migrosUrl: `${origin}/migros`,
    rootDir,
  });
});

afterEach(async () => {
  // still open if the export failed
  if (exporter.browser) {
    await exporter.browser.close();
  }
  fs.rmSync(rootDir, { force: true, maxRetries: 5, recursive: true });
});

test("downloads the CSV of every Migros page", async () => {
  await exporter.handleMigros();

  assert.ok(requests.includes("/migros?period=2023-01-01_2023-12-31"));
  const downloads = path.join(rootDir, "downloads", "migros");
  assert.deepEqual(fs.readdirSync(downloads).sort(), ["recipes-0.csv", "recipes-1.csv"]);
  assert.match(fs.readFileSync(path.join(downloads, "recipes-0.csv"), "utf8"), /Page 1/);
  assert.match(fs.readFileSync(path.join(downloads, "recipes-1.csv"), "utf8"), /Page 2/);
});

test("downloads the Coop receipts and converts them to CSV", async () => {
  await exporter.handleCoop();

  const downloads = path.join(rootDir, "downloads", "coop");
  assert.deepEqual(fs.readdirSync(downloads), ["receipt-02.11.23.csv"]);
  assert.match(fs.readFileSync(path.join(downloads, "receipt-02.11.23.csv"), "utf8"), /Bio Milch 1L/);
  assert.deepEqual(fs.readdirSync(path.join(rootDir, "tmp-downloads")), []);
});
