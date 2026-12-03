import { build } from "esbuild";
import { expect, test } from "@playwright/test";

let fixture;
test.beforeAll(async () => {
  const bundle = await build({
    entryPoints: ["tests/browser/BlogEditorFixture.tsx"],
    bundle: true,
    outfile: "blog-editor-fixture.js",
    platform: "browser",
    write: false,
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  fixture = bundle.outputFiles[0].text;
});

test.beforeEach(async ({ page }) => {
  await page.route("https://example.invalid/**", (route) => route.abort());
  await page.setContent('<main id="root"></main>');
  await page.addScriptTag({ content: fixture });
});

test("existing HTML survives formatting updates and selection survives link entry", async ({ page }) => {
  const body = page.getByRole("textbox", { name: "Post text" });
  await expect(body.locator("ol")).toHaveAttribute("start", "3");
  await expect(body.getByAltText("A lake")).toHaveAttribute("src", "https://example.invalid/photo.png");
  await expect(body.locator("figcaption")).toHaveText("At the lake");
  await body.focus();
  await body.locator("h4").evaluate((heading) => {
    const range = document.createRange();
    range.selectNodeContents(heading);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe("About the story");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body.locator("h4 strong")).toHaveText("About the story");
  await page.getByRole("button", { name: "Add a link to the selected text" }).click();
  await page.getByRole("textbox", { name: "Link address" }).fill("/story");
  await page.getByRole("button", { name: "Insert link", exact: true }).click();
  await expect(body.locator('h4 a[href="/story"]')).toHaveText("About the story");
  await expect(page.getByTestId("saved-output")).toContainText("<figcaption>At the lake</figcaption>");
});

test("paste keeps paragraphs and line breaks and drops rich clipboard markup", async ({ page }) => {
  const body = page.getByRole("textbox", { name: "Post text" });
  await body.fill("");
  await body.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", "First\r\nSecond\r\n\r\n<third>");
    transfer.setData("text/html", "<strong>Different content</strong>");
    const event = new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true });
    if (!event.clipboardData?.getData("text/plain")) Object.defineProperty(event, "clipboardData", { value: transfer });
    element.dispatchEvent(event);
  });
  await expect(body.locator("p")).toHaveCount(2);
  await expect(body.locator("p").first().locator("br")).toHaveCount(1);
  await expect(body.locator("p").last()).toHaveText("<third>");
  await expect(body.locator("strong")).toHaveCount(0);
  await expect(page.getByTestId("saved-output")).toContainText("<p>First<br>Second</p><p>&lt;third&gt;</p>");
});
