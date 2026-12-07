const assert = require("node:assert/strict");
const { join } = require("node:path");
const { chromium, webkit } = require("playwright");
const { version: integrationVersion } = require("../custom_components/nikas_rooms/manifest.json");
const { ui_version: uiVersion } = require("../.nikas-ui-standard.json");

const script = join(__dirname, "../custom_components/nikas_rooms/frontend/nikas-rooms-panel.js");
const dimensions = [[320, 700], [359, 700], [360, 700], [430, 932], [932, 430], [768, 1024], [1024, 768], [1440, 900]];

async function checkHeader(page, width) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://rooms.test/**", route => route.fulfill({
    contentType: "text/html",
    body: `<style>html,body{height:100%;margin:0}ha-panel{display:block;height:100%;width:${width}px}
    :root{--paper-font-body1_-_font-family:"DejaVu Sans",sans-serif;--card-background-color:#fff}</style><ha-panel></ha-panel>`,
  }));
  await page.goto("https://rooms.test/dashboard-rooms-v11/rooms?return_to=/dashboard-actions/home");
  await page.addScriptTag({ path: script });
  await page.evaluate(version => {
    const panel = document.createElement("nikas-rooms-v11");
    const hass = {
      themes: { darkMode: false },
      areas: {}, devices: {}, entities: {}, states: {},
      callWS: ({ type }) => {
        window.registryCalls.push(type);
        return Promise.resolve([]);
      },
    };
    window.registryCalls = [];
    window.navigationEvents = 0;
    window.addEventListener("location-changed", () => { window.navigationEvents += 1; });
    document.querySelector("ha-panel").append(panel);
    panel.hass = hass;
    panel.panel = { config: { integration_version: version } };
  }, integrationVersion);
  const measured = await page.evaluate(version => {
    const panel = document.querySelector("nikas-rooms-v11");
    const title = panel.shadowRoot.querySelector(".title-return");
    const label = panel.shadowRoot.getElementById("header-version");
    const refresh = panel.shadowRoot.querySelector(".refresh");
    const rect = title.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(label);
    const textRect = range.getBoundingClientRect();
    const currentText = label.textContent;
    panel.panel = { config: {} };
    const fallbackText = label.textContent;
    panel.panel = { config: { integration_version: version } };
    const lightColor = getComputedStyle(refresh).color;
    const lightBackground = getComputedStyle(refresh).backgroundColor;
    panel.hass = { ...panel._hass, themes: { darkMode: true } };
    const darkColor = getComputedStyle(refresh).color;
    const darkBackground = getComputedStyle(refresh).backgroundColor;
    const style = getComputedStyle(label);
    return {
      titleHeight: rect.height,
      headerHeight: panel.shadowRoot.querySelector("header").getBoundingClientRect().height,
      center: rect.left + rect.width / 2,
      textFits: textRect.left >= labelRect.left - 1 && textRect.right <= labelRect.right + 1,
      fontWeight: style.fontWeight,
      currentText, fallbackText,
      labelPreserved: panel.shadowRoot.getElementById("header-version") === label,
      lightColor, lightBackground, darkColor, darkBackground,
    };
  }, integrationVersion);
  assert.equal(measured.currentText, `UI v${uiVersion} / ${integrationVersion}`);
  assert.equal(measured.fallbackText, `UI v${uiVersion} / —`);
  assert.equal(measured.labelPreserved, true);
  assert.equal(measured.titleHeight, 52);
  assert.equal(measured.headerHeight, 60);
  assert.ok(Math.abs(measured.center - width / 2) <= 2, `Off-center title at ${width}px`);
  assert.ok(measured.textFits, `Clipped version label at ${width}px`);
  assert.equal(measured.fontWeight, "500");
  assert.equal(measured.lightColor, "rgb(0, 0, 0)");
  assert.equal(measured.lightBackground, "rgb(255, 255, 255)");
  assert.equal(measured.darkColor, "rgb(255, 255, 255)");
  assert.notEqual(measured.darkBackground, measured.lightBackground);

  if (width === 320) {
    await page.evaluate(() => { window.registryCalls.length = 0; });
    await page.locator(".refresh").click();
    await page.locator('.refresh[aria-busy="true"]').waitFor();
    await page.locator(".refresh.is-success").waitFor();
    assert.deepEqual(await page.evaluate(() => window.registryCalls), [
      "config/area_registry/list", "config/device_registry/list",
      "config/entity_registry/list", "config/label_registry/list",
    ]);
  }
  await page.locator(".title-return").press("Enter");
  assert.equal(new URL(page.url()).pathname, "/home/overview");
  assert.equal(await page.evaluate(() => window.navigationEvents), 1);
  assert.deepEqual(errors, []);
}

(async () => {
  const selection = process.env.ROOMS_BROWSER === "webkit" ? webkit : chromium;
  const browser = await selection.launch({ executablePath: process.env.ROOMS_BROWSER_EXECUTABLE });
  try {
    for (const [width, height] of dimensions) {
      const page = await browser.newPage({ viewport: { width: Math.max(800, width), height } });
      await checkHeader(page, width);
      await page.close();
    }
    console.log(`Rooms header passed in ${selection.name()} at ${dimensions.length} panel sizes`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
