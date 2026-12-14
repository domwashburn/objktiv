// Run after changing identity.svg. The exported PNGs ship with the app.
import { chromium } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";

const mark = await readFile("identity.svg", "utf8");
await mkdir("public/icons", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage();
  for (const [name, size, rounded] of [
    ["apple-touch-icon", 180, false],
    ["objectify-192", 192, true],
    ["objectify-512", 512, true],
    ["maskable-512", 512, false],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>
      body {margin:0; height:100vh; background:#181925; display:grid; place-items:center}
      main {background:#181925; width:100%; height:100%; display:grid; place-items:center; border-radius:22%}
      svg {width:68%}
      ${rounded ? "body {background:transparent}" : ""}
    </style><main>${mark}</main>`);
    await page.screenshot({
      path: "public/icons/" + name + ".png",
      omitBackground: true,
    });
  }
} finally {
  await browser.close();
}
