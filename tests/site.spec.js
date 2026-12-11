// Browser tests for the Phage DNA Modification Analysis site.
// Every test loads tests/mock-supabase.js first, so the site talks to a stand-in database with made-up phages.
const { test, expect } = require("@playwright/test");
const path = require("path");

async function open(page, hash, role) {
  if (role) await page.addInitScript((r) => { window.__TEST_ROLE__ = r; }, role);
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) { /* first visit */ } });
  await page.addInitScript({ path: path.join(__dirname, "mock-supabase.js") });
  await page.goto("/index.html" + hash);
}
const db = (page, expr) => page.evaluate(`(() => { const D = window.__DB__; return ${expr}; })()`);
const cells = async (loc) => (await loc.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());

test.describe("virtual digest arithmetic", () => {
  test("counts sites and fragment sizes, linear and circular, with ambiguity codes", async ({ page }) => {
    await open(page, "#/");
    const r = await page.evaluate(() => {
      const DG = window.Digest, seq = "AAAA" + "GGATCC" + "TTTTTTTTTT" + "GGATCC" + "CCCC";   // BamHI sites at 4 and 20; 30 bases
      return { lin: DG.digest(seq, "GGATCC", false), circ: DG.digest(seq, "GGATCC", true), none: DG.digest(seq, "GAATTC", false), iupac: DG.digest("TTACATGTAA", "RCATGY", false) };
    });
    expect(r.lin).toEqual({ sites: 2, fragments: [16, 10, 4] });
    expect(r.circ.sites).toBe(2);
    expect(r.circ.fragments.reduce((a, b) => a + b, 0)).toBe(30);
    expect(r.none).toEqual({ sites: 0, fragments: [30] });
    expect(r.iupac.sites).toBe(1);
  });
});

test.describe("Phages tab", () => {
  test("lists phages and filters to those that need checking", async ({ page }) => {
    await open(page, "#/");
    await expect(page.locator("table.list tbody tr")).toHaveCount(12);
    await page.selectOption('select[data-lf="digest"]', "tocheck");
    await expect(page.locator("table.list tbody tr")).toHaveCount(10);   // 11 phages have a digest, one of them is checked
    await page.selectOption('select[data-lf="digest"]', "checked");
    await expect(page.locator("table.list tbody tr")).toHaveCount(1);
    await page.selectOption('select[data-lf="digest"]', "no");
    await expect(page.locator("table.list tbody tr")).toHaveCount(1);
  });
  test("filters to phages with no digest image", async ({ page }) => {
    await open(page, "#/");
    await page.selectOption('select[data-lf="image"]', "yes");
    await expect(page.locator("table.list tbody tr")).toHaveCount(1);          // only Phage07 has a picture in the stand-in data
    await expect(page.locator("table.list tbody tr")).toContainText("Phage07");
    await page.selectOption('select[data-lf="image"]', "no");
    await expect(page.locator("table.list tbody tr")).toHaveCount(11);
    await expect(page.locator("table.list tbody tr").first()).toContainText("no image");
  });
  test("the menu bar highlights the open page", async ({ page }) => {
    await open(page, "#/analysis");
    await expect(page.locator("header nav a.on")).toHaveText("Analysis");
    await page.click('header nav a[href="#/enzymes"]');
    await expect(page.locator("header nav a.on")).toHaveText("Enzyme details");
  });
});

test.describe("Phage page", () => {
  test("shows the name, ID and host on one row, the add-image button, a summary, and results inside the image card", async ({ page }) => {
    await open(page, "#/phage/p01");
    const head = page.locator(".phead");
    await expect(head).toContainText("Phage01");
    await expect(head).toContainText("ID 000002");
    await expect(head).toContainText("Mycobacterium smegmatis mc2155");
    await expect(page.locator("label.btn", { hasText: "Add a digest image" })).toBeVisible();
    await expect(page.locator(".psum")).toContainText("Likely modified");
    await expect(page.locator(".psum")).toContainText("G/C");
    const card = page.locator(".imgbox").first();
    await expect(card).toContainText("Digest image 1");
    await expect(card.locator("table.dres tbody tr td").first().locator("a.btn")).toHaveText("Edit digest");
    await card.locator("table.dres a.btn").click();
    await expect(page).toHaveURL(/#\/phage\/p01\/digest\/xp01$/);
  });
  test("a phage opens straight on its digest; its own page is kept for phages with several digests", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => {                                                  // p08 gets a second digest
      const D = window.__DB__, x = D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08");
      D.restriction_digest_experiments.push(Object.assign({}, x, { restriction_digest_experiment_id: "xp08b", experiment_date: "2026-11-01" }));
    });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    await expect(page.locator('table.list tbody tr[data-pid="p11"]')).toHaveAttribute("data-go", "#/phage/p11/digest/new");       // no digest: a new one
    await expect(page.locator('table.list tbody tr[data-pid="p09"]')).toHaveAttribute("data-go", "#/phage/p09/digest/xp09");      // one digest: that one
    await expect(page.locator('table.list tbody tr[data-pid="p08"]')).toHaveAttribute("data-go", "#/phage/p08");                 // several: the phage's page, with a summary and every digest
    await page.locator('table.list tbody tr[data-pid="p11"] td').first().click();
    await page.waitForSelector(".savebar");
    await expect(page.locator(".imgblock label.btn", { hasText: "Add a digest image" })).toBeVisible();
    await expect(page.locator(".pnav a").first()).toHaveText("← All phages");
    await page.evaluate(() => { location.hash = "#/phage/p09/digest/xp09"; });
    await page.waitForSelector(".savebar");
    await expect(page.locator(".card .dstrip .dimg")).toHaveCount(1);                     // the Digests section, inside the frame
    await expect(page.locator(".dstrip label.addmore")).toContainText("+ Add another digest image");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector(".savebar");
    await expect(page.locator(".pnav a").first()).toHaveAttribute("href", "#/phage/p08");
    await expect(page.locator(".pnav a").first()).toContainText("summary of all 2 digests");
    await expect(page.locator(".dstrip .dimg")).toHaveCount(2);
    await expect(page.locator('.dstrip a.dall')).toHaveAttribute("href", "#/phage/p08");
    await page.click('.pnav [data-act="savenext"]');                                      // Next leaves the phage, not just the digest
    await page.waitForFunction(() => !/p08/.test(location.hash));
  });
  test("more digest images can be added from the digest page, then filled in one by one", async ({ page }) => {
    await open(page, "#/phage/p09/digest/xp09");
    await page.waitForSelector(".savebar");
    const gel = path.join(__dirname, "fixtures", "gel.png");
    await page.setInputFiles(".dstrip [data-replicate]", gel);
    await expect(page.locator(".dstrip .dimg")).toHaveCount(2);
    await page.waitForFunction(() => !/xp09$/.test(location.hash));                       // the new digest opens at once
    await expect(page.locator(".dstrip .dimg.on")).toContainText("Digest 2");
    await expect(page.locator(".dstrip .dimg.on")).toContainText("results to add");
    await expect(page.locator(".savebar .msg")).toContainText("Digest 2 added and opened");
    await expect(page.locator(".gp.photo .zoomwrap")).toBeVisible();                      // its own image, not the first digest's
    const second = await page.evaluate(() => location.hash);
    await page.setInputFiles(".dstrip [data-replicate]", gel);
    await expect(page.locator(".dstrip .dimg")).toHaveCount(3);
    await page.waitForFunction((h) => location.hash !== h, second);
    await expect(page.locator(".dstrip .dimg.on")).toContainText("Digest 3");
    expect(await page.evaluate(() => window.__DB__.restriction_digest_experiments.filter((x) => x.phage_id === "p09" && x.gel_image_path).length)).toBeGreaterThanOrEqual(2);
    await page.locator(".dstrip .dimg").first().click();                                  // back to the first digest
    await page.waitForFunction(() => /xp09$/.test(location.hash));
    await expect(page.locator('.dstrip a.dall')).toHaveText("Summary of all 3 digests");
  });
  test("an enzyme list put together on the digest page can be saved as a preset", async ({ page }) => {
    await open(page, "#/phage/p09/digest/xp09");
    await page.waitForSelector(".savebar");
    await page.evaluate(() => { document.querySelector('details[data-sec="enz"]').open = true; document.querySelector('details[data-sec="oenz"]').open = true; });
    const before = await page.evaluate(() => window.__DB__.restriction_enzyme_presets.length);
    const on = page.locator("[data-pick]:checked:not(:disabled)").first();
    if (await page.locator(".psave").count() === 0) await on.dispatchEvent("click");      // change the list so it matches no preset
    await expect(page.locator(".psave")).toBeVisible();
    await page.fill("[data-presetname]", "My test list");
    await page.click('[data-act="presetsave"]');
    await expect(page.locator(".savebar .msg")).toContainText('Preset "My test list" saved');
    expect(await page.evaluate(() => window.__DB__.restriction_enzyme_presets.length)).toBe(before + 1);
    await expect(page.locator(".pcard", { hasText: "My test list" })).toContainText("in use");
    await expect(page.locator(".psave")).toHaveCount(0);                                  // the list is now a preset
  });
  test("a draft genome with no length on the phage record shows its longest contig, marked draft", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => {                                                  // p10: a draft stored by the tracker, no length on the record
      Object.assign(window.__DB__.phage_catalog_public[10], { genome_length_bp: null, selected_assembly_id: "asm10" });
      window.__DB__.phage_workflow_status_public.push({ phage_id: "p10", selected_assembly_id: "asm10", longest_contig_length_bp: 23376, number_of_contigs: 9 });
      window.__FILES__.set("genome-fasta/assemblies/asm10.fasta", ">asm10\nACGT\n");
    });
    await page.reload();
    const row = page.locator('tr[data-pid="p10"]');
    await expect(row).toContainText("23,376");
    await expect(row).toContainText("draft");
    await expect(row).not.toContainText("uploaded");
  });
  test("Add digest result shows only once the phage has a digest image", async ({ page }) => {
    await open(page, "#/phage/p11");
    await expect(page.locator(".imgbox")).toContainText("No digest image yet");
    await expect(page.locator(".imgbox a.btn", { hasText: "Add digest result" })).toHaveCount(0);
    await page.setInputFiles("[data-replicate]", path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".imgbox a.btn.primary", { hasText: "Add digest result" })).toHaveCount(1);
  });
});

test.describe("Digest page", () => {
  test("keyboard sets results, arrows move an enzyme, and saving keeps the control name", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await page.keyboard.press("3");                       // first enzyme: does not digest
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("2");                       // third enzyme: partial
    await page.locator("table.results thead th:not(.un)").nth(1).locator('[data-dir="1"]').click();   // move the first enzyme one place right
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    const x = await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08")`);
    expect(x.lane_layout.slice(0, 4)).toEqual(["L", "U", "e1", "e0"]);
    expect(x.control_name).toBe("Lambda DNA");
    expect(x.results_checked).toBe(true);
    expect(x.no_control).toBe(true);
    const rs = await db(page, `Object.fromEntries(D.restriction_digest_results.filter((r) => r.restriction_digest_experiment_id === "xp08").map((r) => [r.restriction_enzyme_id, [r.observed_result, r.lane_number]]))`);
    expect(rs.e0).toEqual(["No digestion", 4]);
    expect(rs.e1).toEqual(["Digestion", 3]);
    expect(rs.e2[0]).toBe("Partial digestion");
  });
  test("a digest counts as checked only when every enzyme has a result; there is no box to tick", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => { const D = window.__DB__, i = D.restriction_digest_results.findIndex((r) => r.restriction_digest_experiment_id === "xp08"); D.restriction_digest_results.splice(i, 1); D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").results_checked = true; });
    await page.reload();
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    await expect(page.locator("[data-chk]")).toHaveCount(0);
    await expect(page.locator('.savebar [data-act="savenext"]')).toHaveText("Next phage ▶");
    await page.locator("table.results td.un button", { hasText: "1 band" }).click();
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    const chk = () => db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").results_checked`);
    expect(await chk()).toBe(false);                       // one enzyme still has no result
    await page.locator("table.results button.call.unset").first().click();
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await chk()).toBe(true);
  });
  test("an enzyme with a saved result can be removed by anyone who can edit", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    const n = () => db(page, `D.restriction_digest_results.filter((r) => r.restriction_digest_experiment_id === "xp08").length`);
    const before = await n(), cols = await page.locator("table.results thead th:not(.un)").count();
    await page.locator("table.results thead th:not(.un)").nth(1).locator("[data-drop]").click();
    await expect(page.locator("table.results thead th:not(.un)")).toHaveCount(cols - 1);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await n()).toBe(before - 1);
  });
  test("a new digest starts on today's date, then takes the date of its gel file", async ({ page }) => {
    await open(page, "#/phage/p08/digest/new");
    await page.waitForSelector(".savebar");
    await expect(page.locator('[data-ctlwhere="1"]')).toBeChecked();              // the control is taken to be on this image
    await expect(page.locator(".gels.fourup .gladder select")).toHaveValue("100 bp ladder (PstI + NcoI)");   // the default ladder, beside the gel image
    const today = await page.evaluate(() => { const d = new Date(), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; });
    await expect(page.locator('input[data-f="date"]')).toHaveValue(today);
    // a gel image then gives the digest the file's own date
    const fs = require("fs"), os = require("os"), old = path.join(os.tmpdir(), "old-gel.png");
    fs.copyFileSync(path.join(__dirname, "fixtures", "gel.png"), old); fs.utimesSync(old, new Date("2026-10-15T12:00:00"), new Date("2026-10-15T12:00:00"));
    await page.setInputFiles('.imgblock [data-upload="gel"]', old);
    await expect(page.locator(".savebar .msg")).toContainText("Date set to 2026-10-15");
    await expect(page.locator('input[data-f="date"]')).toHaveValue("2026-10-15");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });   // a digest that already has results keeps its own date
    await page.waitForSelector("table.results");
    const kept = await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").experiment_date`);
    await expect(page.locator('input[data-f="date"]')).toHaveValue(kept || "");
  });
  test("Previous and Next save changes and walk the Phages tab's list; the phage page has the same pair", async ({ page }) => {
    await open(page, "#/");
    const ids = await page.evaluate(() => [...document.querySelectorAll("table.list tbody tr")].map((r) => r.dataset.pid));
    const k = ids.indexOf("p08");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    await page.locator("table.results td.un button", { hasText: "2+ bands" }).click();      // an unsaved change
    await page.click('.savebar [data-act="savenext"]');
    await expect(page).toHaveURL(new RegExp(`#/phage/${ids[k + 1]}/digest/(x${ids[k + 1]}|new)$`));
    expect(await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").uncut_lane_bands`)).toBe("multiple");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    await page.click('.savebar [data-act="saveprev"]');
    await expect(page).toHaveURL(new RegExp(`#/phage/${ids[k - 1]}/digest/(x${ids[k - 1]}|new)$`));
    // the phage page (kept for phages with several digests): its pair leads straight to the neighbours' digests
    await page.evaluate(() => { location.hash = "#/phage/p08"; });
    await expect(page.locator(".pnav a.pnext")).toHaveAttribute("href", new RegExp(`^#/phage/${ids[k + 1]}/digest/(x${ids[k + 1]}|new)$`));
    await expect(page.locator(".pnav a.pprev")).toHaveAttribute("href", new RegExp(`^#/phage/${ids[k - 1]}/digest/(x${ids[k - 1]}|new)$`));
    await page.click(".pnav a.pnext");
    await page.waitForSelector(".savebar");
    await expect(page).toHaveURL(new RegExp(`#/phage/${ids[k + 1]}/digest/(x${ids[k + 1]}|new)$`));
    await page.evaluate((id) => { location.hash = `#/phage/${id}`; }, ids[0]);               // the first phage has no previous
    await expect(page.locator(".pnav span.pprev.off")).toHaveCount(1);
  });
  test("header search, class filter, position and Ctrl+arrows", async ({ page }) => {
    await open(page, "#/");
    await expect(page.locator("header .brand")).toHaveText("DNA Digest Analysis");
    // header search: by name, then by lab ID
    await page.fill("#hq", "phage08");
    await expect(page.locator("#hqlist a").first()).toContainText("Phage08");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/phage\/p08\/digest\/xp08$/);                 // a phage with one digest opens on that digest
    await page.waitForSelector(".savebar");
    await expect(page.locator(".card h2")).toContainText("Phage08");
    await expect(page.locator(".pnav a").first()).toHaveText("← All phages");
    const id = (await page.locator(".card h2 .sub").first().innerText()).match(/ID (\d+)/)[1];
    await page.fill("#hq", String(parseInt(id, 10)));
    await expect(page.locator("#hqlist a").first()).toContainText("Phage08");
    await page.fill("#hq", "zzzz");
    await expect(page.locator("#hqlist .none")).toHaveText("No phage matches");
    await page.keyboard.press("Escape");
    // position and Ctrl + arrows on the phage page
    await page.evaluate(() => { location.hash = "#/phage/p08"; });
    await expect(page.locator(".phead")).toContainText("Phage08");
    const pos = await page.locator(".pnav .pos").innerText();
    expect(pos).toMatch(/^\d+ of \d+$/);
    const nextHref = await page.locator(".pnav a.pnext").getAttribute("href");
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Control+ArrowRight");
    await expect(page).toHaveURL(new RegExp(nextHref.replace("#", "#") + "$"));
    await page.waitForSelector(".savebar");                                         // the next phage's digest has loaded
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Control+ArrowLeft");
    await expect(page).toHaveURL(/#\/phage\/p08\/digest\/xp08$/);
    // the digest page shows the same position between Previous and Next
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector(".savebar");
    await expect(page.locator(".savebar .stepper .pos")).toHaveText(pos);
    // class filter: one click narrows the list to a range of lab IDs
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForSelector("table.list tbody tr");
    await page.addInitScript(() => { const c = window.__DB__.phage_catalog_public; c[2].lab_phage_id = "RUD-000700"; c[5].lab_phage_id = "RUD-000780"; c[6].lab_phage_id = "RUD-000781"; });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    await page.click("button.clsbtn[data-cls]");
    await expect(page.locator("table.list tbody tr")).toHaveCount(2);
    await expect(page.locator(".classprog")).toContainText("2026 TMM progress");      // how far the class has got
    await expect(page.locator(".classprog")).toContainText("of 2 have a gel image");
    await expect(page.locator("button.clsbtn[data-cls]")).toHaveClass(/on/);
    await page.click("button.clsbtn[data-cls]");
    expect(await page.locator("table.list tbody tr").count()).toBeGreaterThan(2);
  });
  test("Next from a digest onto a phage with no digest opens a new digest for it, and no file picker", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => { const D = window.__DB__; D.restriction_digest_results = D.restriction_digest_results.filter((r) => r.restriction_digest_experiment_id !== "xp07"); D.restriction_digest_experiments = D.restriction_digest_experiments.filter((e) => e.restriction_digest_experiment_id !== "xp07"); });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    const ids = await page.evaluate(() => [...document.querySelectorAll("table.list tbody tr")].map((r) => r.dataset.pid));
    const k = ids.indexOf("p07"), before = ids[k - 1];
    await page.evaluate((b) => { location.hash = `#/phage/${b}/digest/x${b}`; }, before);
    await page.waitForSelector(".savebar");
    let picked = 0; page.on("filechooser", () => { picked += 1; });
    await page.click('.savebar [data-act="savenext"]');
    await expect(page).toHaveURL(/#\/phage\/p07\/digest\/new$/);
    await expect(page.locator(".imgblock label.btn", { hasText: "Add a digest image" })).toBeVisible();
    await page.waitForTimeout(400);
    expect(picked).toBe(0);
  });
  test("warns before leaving with unsaved changes, and stays when the user cancels", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await page.keyboard.press("3");
    let asked = 0;
    page.once("dialog", (d) => { asked += 1; d.dismiss(); });
    await page.click('header nav a[href="#/analysis"]');
    await expect(page).toHaveURL(/digest\/xp08$/);
    expect(asked).toBe(1);
    await expect(page.locator("table.results button.call.on.bad")).toHaveCount(1);   // the unsaved result is still there
    page.once("dialog", (d) => d.accept().catch(() => {}));
    await page.click('header nav a[href="#/analysis"]');
    await expect(page).toHaveURL(/#\/analysis$/);
    await page.waitForSelector("table.main");
  });
  test("Cancel leaves the digest without saving and without asking", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await page.keyboard.press("3");
    let asked = 0;
    page.on("dialog", (d) => { asked += 1; d.dismiss().catch(() => {}); });
    await page.click('[data-act="cancel"]');
    await expect(page).toHaveURL(/#\/$/);                                           // one digest only: back to the list
    await page.waitForSelector("table.list tbody tr");
    expect(asked).toBe(0);
    expect(await db(page, `D.restriction_digest_results.find((r) => r.restriction_digest_experiment_id === "xp08" && r.restriction_enzyme_id === "e0").observed_result`)).toBe("Digestion");
  });
  test("an editor can delete a digest; a student only one they created", async ({ page, browser }) => {
    await open(page, "#/phage/p09/digest/xp09");
    await page.click('[data-act="del"]');
    await page.click('[data-act="delyes"]');
    await expect(page).toHaveURL(/#\/$/);                                           // its only digest is gone: back to the list
    expect(await db(page, `D.restriction_digest_experiments.some((e) => e.restriction_digest_experiment_id === "xp09") || D.restriction_digest_results.some((r) => r.restriction_digest_experiment_id === "xp09")`)).toBe(false);
    const other = await browser.newPage();
    await open(other, "#/phage/p08/digest/xp08", "student");
    await other.waitForSelector(".savebar");
    await expect(other.locator('[data-act="del"]')).toHaveCount(0);
    await other.addInitScript(() => { window.__DB__.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").created_by = "u1"; });
    await other.reload();
    await other.waitForSelector(".savebar");
    await expect(other.locator('[data-act="del"]')).toHaveCount(1);
    await other.close();
    const ed = await browser.newPage();
    await open(ed, "#/phage/p07/digest/xp07", "editor");
    await ed.waitForSelector(".savebar");
    await ed.click('[data-act="del"]');
    await ed.click('[data-act="delyes"]');
    await expect(ed).toHaveURL(/#\/$/);
    await ed.close();
  });
  test("a preset fills in the lanes", async ({ page }) => {
    await open(page, "#/phage/p11/digest/new");
    await page.click("[data-preset]");
    await expect(page.locator('details[data-sec="enz"] > summary')).toContainText("Ladder, Uncut, BamHI, SalI, KpnI");
    const other = page.locator('details[data-sec="oenz"]');                         // the single-enzyme tick boxes are folded away under "Other enzymes"
    await expect(other.locator("> summary")).toContainText("Other enzymes");
    expect(await other.evaluate((d) => d.open)).toBe(false);
    await other.locator("> summary").click();
    await expect(other.locator(".picks label.pick").first()).toBeVisible();
    await expect(page.locator(".order")).toHaveCount(0);                              // no separate Lane order row: the arrows in the result table do it
    await page.locator("table.results th.un button[data-move][data-dir='1']").click(); // Uncut moves one lane to the right
    await expect(page.locator('details[data-sec="enz"] > summary')).toContainText("Ladder, BamHI, Uncut, SalI, KpnI");
    await page.locator("table.results thead th:not(.un) button[data-emove][data-dir='1']").first().click();   // BamHI swaps with the next enzyme
    await expect(page.locator('details[data-sec="enz"] > summary')).toContainText("Ladder, SalI, Uncut, BamHI, KpnI");
  });
  test("an uploaded genome FASTA is used for the virtual digest", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await expect(page.locator(".note.warn")).toContainText("No virtual digest yet");
    const fasta = ">test genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator(".card > p.sub").first()).toContainText("Temporary genome uploaded on this site");
    await expect(page.locator("table.results tbody tr").nth(1).locator("td:not(.un)").first()).toContainText("1 cut");   // BamHI
    expect(await page.evaluate(() => [...window.__FILES__.keys()])).toEqual(["genome-fasta/p08.fasta"]);
  });
  test("a new digest takes the enzyme list for its phage's host and year, and the gels stand on one row", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => {
      const D = window.__DB__, host = D.phage_catalog_public.find((p) => p.phage_id === "p08").host_genus;
      D.restriction_enzyme_presets.length = 0;
      D.restriction_enzyme_presets.push({ restriction_enzyme_preset_id: "other", preset_name: "2026-other-host", lane_layout: ["L", "U", "e1"], preset_year: 2026, host_genera: ["Nohost"] });
      D.restriction_enzyme_presets.push({ restriction_enzyme_preset_id: "y25", preset_name: "2025-list", lane_layout: ["L", "U", "e0"], preset_year: 2025, host_genera: [host] });
      D.restriction_enzyme_presets.push({ restriction_enzyme_preset_id: "y26", preset_name: "2026-list", lane_layout: ["L", "U", "e0", "e4"], preset_year: 2026, host_genera: [host] });
    });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/new"; });
    await page.waitForSelector(".savebar");
    // no isolation date on record: the latest list for this host, with or without a sequence
    await expect(page.locator("table.results thead th:not(.un)")).toHaveCount(3);  // the row label and two enzymes
    await expect(page.locator(".savebar .msg")).toContainText('"2026-list" enzyme list was applied');
    // step 1 holds the control; the page is two steps
    expect(await page.locator("h4.step").allInnerTexts()).toEqual([expect.stringContaining("Digest image and control"), expect.stringContaining("Results and gels")]);
    await expect(page.locator('details[data-sec="ctl"]')).toHaveCount(0);
    // the result table comes before the gels, and the gels are on one row: gel image, virtual lab digest, virtual control digest
    expect(await page.evaluate(() => !!(document.querySelector("table.results").compareDocumentPosition(document.querySelector("#gels")) & 4))).toBe(true);
    expect(await page.locator("#gels .gph b").allInnerTexts()).toEqual(["Gel image", "Virtual lab digest", "Virtual control digest"]);
    await expect(page.locator("#vgelc svg")).toHaveCount(1);                        // lambda, cut with the same enzymes
    const fasta = ">test genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator("#vgel svg")).toHaveCount(1);
    const labels = (sel) => page.evaluate((q) => [...document.querySelectorAll(q + " svg text")].map((t) => t.textContent.trim()).filter((t) => /^(Ladder|Uncut|[A-Z][a-z]{2}[A-Z])/.test(t)), sel);
    expect(await labels("#vgel")).toEqual(await labels("#vgelc"));                  // the same lanes in the same order, each on its own gel
    const tops = await page.evaluate(() => [...document.querySelectorAll("#gels .gp")].map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);                                             // one row
    // both virtual gels start at the same height, whatever the wells setting
    await page.evaluate(() => { const r = document.querySelector('input[data-gelnum="wells"]'); r.value = 40; r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); });
    const gelTops = await page.evaluate(() => ["#vgel", "#vgelc"].map((q) => Math.round(document.querySelector(q + " svg").getBoundingClientRect().top)));
    expect(gelTops[0]).toBe(gelTops[1]);
    // a virtual digest that is part of the picture is not drawn again
    await page.locator('[data-shows="control_virtual"]').check();
    expect(await page.locator("#gels .gph b").allInnerTexts()).toEqual(["Gel image", "Virtual lab digest"]);
    await page.locator('[data-shows="lab_virtual"]').check();
    expect(await page.locator("#gels .gph b").allInnerTexts()).toEqual(["Gel image"]);
    await page.locator('[data-shows="lab_virtual"]').uncheck();
    await page.locator('[data-shows="control_virtual"]').uncheck();
    // a separate control image adds a fourth panel; no control leaves two
    await page.locator('[data-ctlwhere="0"]').check();
    expect(await page.locator("#gels .gph b").allInnerTexts()).toEqual(["Gel image", "Control image", "Virtual lab digest", "Virtual control digest"]);
    await expect(page.locator('.imgblock input[data-upload="control"]')).toBeAttached();
    await page.locator('[data-ctlwhere="none"]').check();
    expect(await page.locator("#gels .gph b").allInnerTexts()).toEqual(["Gel image", "Virtual lab digest"]);
    // what else the picture shows is kept with the image
    await page.locator('[data-ctlwhere="1"]').check();
    await page.setInputFiles('.imgblock [data-upload="gel"]', path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".savebar .msg")).toContainText("Saved with this digest");
    await page.locator('[data-shows="lab_virtual"]').check();
    await page.locator('[data-shows="control_virtual"]').check();
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    const x = await db(page, `(() => { const e = D.restriction_digest_experiments[D.restriction_digest_experiments.length - 1]; return [e.control_on_same_gel, Object.values(e.image_contents)[0], e.ladder]; })()`);
    expect(x).toEqual([true, ["lab", "control", "lab_virtual", "control_virtual"], "100 bp ladder (PstI + NcoI)"]);
  });
  test("Redo digest: one tick box with an info box; it shows on the phage page, the list and Data quality", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await expect(page.locator("h4.step .redoh label")).toHaveText("Redo digest");  // beside the "Results and gels" heading
    await expect(page.locator(".redoh .tip")).toBeHidden();
    await page.locator(".redoh .info").focus();                                   // hover or focus opens the info box
    await expect(page.locator(".redoh .tip")).toBeVisible();
    await expect(page.locator(".redoh .tip")).toContainText("Missing labels · Poor bands");
    await expect(page.locator(".redoh .tip")).toContainText("Poor image");
    await page.click(".redoh input[data-redo]");
    await expect(page.locator(".redoh")).toHaveClass(/on/);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    const x = () => db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").redo_needed`);
    expect(await x()).toBe(true);
    await page.evaluate(() => { location.hash = "#/phage/p08"; });
    await expect(page.locator("table.dres .chip.bad", { hasText: "redo" })).toHaveCount(1);
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForSelector("table.list tbody tr");
    await expect(page.locator("table.list .chip.bad", { hasText: "redo" })).toHaveCount(1);
    await page.evaluate(() => { location.hash = "#/quality"; });
    await expect(page.locator(".redolist")).toContainText("Digests to redo (1)");
    await page.click(".redolist a");
    await page.waitForSelector("table.results");
    await page.click(".redoh input[data-redo]");
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await x()).toBe(false);
  });
  test("the control is set in step 1; when it did not digest, the enzymes that failed can be picked", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await expect(page.locator(".imgblock label.origlink input[data-f='gelOriginal']")).toBeVisible();   // the full-size link is in step 1, not folded away
    await expect(page.locator('details[data-sec="more"]')).toHaveCount(0);
    await expect(page.locator(".imgblock input[data-upload='gel']")).toHaveCount(1);
    await expect(page.locator(".ctlfail")).toHaveCount(0);
    // this digest has no control: the question is hidden until a place for the control is chosen
    await expect(page.locator('[data-ctlwhere="none"]')).toBeChecked();
    await expect(page.locator(".ctlq")).toHaveCount(0);
    await expect(page.locator("#vgelc")).toHaveCount(0);
    await page.locator('[data-ctlwhere="1"]').check();
    expect(await page.locator(".ctlq label.ropt").allInnerTexts()).toEqual(["yes", "no"]);
    await page.locator('[data-ctlok="false"]').check();
    const names = await page.locator(".ctlfail button.why").allInnerTexts();
    expect(names.length).toBe(await page.locator("table.results thead th:not(.un)").count() - 1);   // one per enzyme
    await page.locator(".ctlfail button.why").nth(0).dispatchEvent("click");
    await page.locator(".ctlfail button.why").nth(2).dispatchEvent("click");
    await page.locator(".ctlfail button.why").nth(2).dispatchEvent("click");                        // a second click clears it
    await expect(page.locator(".ctlfail button.why.on")).toHaveCount(1);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    const x = await db(page, `(() => { const e = D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08"); return [e.positive_control_passed, Object.values(e.control_results)]; })()`);
    expect(x).toEqual([false, ["No digestion"]]);
    await page.locator('[data-ctlok="true"]').check();
    await expect(page.locator(".ctlfail")).toHaveCount(0);
    await page.locator('[data-ctlwhere="none"]').check();                          // back to no control: saved as such
    await expect(page.locator(".ctlq")).toHaveCount(0);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `(() => { const e = D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08"); return [e.no_control, e.positive_control_passed]; })()`)).toEqual([true, null]);
  });
  test("a genome on record that the site cannot read says so: on the list, and on the digest page with the places tried", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => {
      const c = window.__DB__.phage_catalog_public.find((p) => p.phage_id === "p08");
      c.genome_length_bp = 76974; c.phagesdb_fasta_url = null; c.selected_assembly_id = "asm08";
      window.__DB__.phage_workflow_status_public.push({ phage_id: "p08", selected_assembly_id: "asm08", assembly_label: "Flye + Medaka (pipeline)", fasta_download_url: "https://example.sharepoint.com/x/Phage08.fasta", circularized: false });
    });
    await page.route("https://example.sharepoint.com/**", (r) => r.fulfill({ status: 403, body: "sign in" }));
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    const row = page.locator('table.list tbody tr[data-pid="p08"]');
    await expect(row.locator(".chip.warn", { hasText: "sequence not uploaded" })).toHaveCount(1);
    await page.selectOption('select[data-lf="genome"]', "unreadable");
    await expect(page.locator("table.list tbody tr")).toHaveCount(1);
    await page.selectOption('select[data-lf="genome"]', "");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    const note = page.locator(".note.warn", { hasText: "No virtual digest yet" });
    await expect(note).toContainText("A genome of 76,974 bp exists for this phage");
    await expect(note.locator("ol.tried li")).toHaveCount(3);
    await expect(note.locator("ol.tried li").nth(0)).toContainText('Lab database: the assembly "Flye + Medaka (pipeline)" is on record, but its FASTA file has not been stored');
    await expect(note.locator("ol.tried li").nth(1)).toContainText("SharePoint");
    await expect(note.locator("ol.tried li").nth(2)).toContainText("PhagesDB: no FASTA link is recorded");
    // uploading the FASTA fixes both places
    const fasta = ">test genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator(".note.warn", { hasText: "No virtual digest yet" })).toHaveCount(0);
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForSelector("table.list tbody tr");
    await expect(page.locator('table.list tbody tr[data-pid="p08"] .chip.warn', { hasText: "sequence not uploaded" })).toHaveCount(0);
  });
  test("the phage page shows the virtual digest beside each gel", async ({ page }) => {
    await open(page, "#/phage/p08");
    await expect(page.locator(".pgels")).toHaveCount(1);
    await expect(page.locator(".pgels .empty").last()).toContainText("No genome sequence yet");   // nothing to cut yet
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    const fasta = ">test genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator("#vgel svg")).toHaveCount(1);
    const onDigest = await page.evaluate(() => [...document.querySelectorAll("#vgel svg text")].map((t) => t.textContent.trim()).filter((t) => /^(Ladder|Uncut|[A-Z][a-z]{2}[A-Z])/.test(t)));
    await page.evaluate(() => { location.hash = "#/phage/p08"; });
    await expect(page.locator(".pgels svg")).toHaveCount(1);
    const onPhage = await page.evaluate(() => [...document.querySelectorAll(".pgels svg text")].map((t) => t.textContent.trim()).filter((t) => /^(Ladder|Uncut|[A-Z][a-z]{2}[A-Z])/.test(t)));
    expect(onPhage).toEqual(onDigest);                                              // the same lanes, in the same order
  });
  test("results strip on the phage page, the Gel ≠ virtual filter, and the list's CSV", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => {                                                  // one result that the sequence does not predict
      const r = window.__DB__.restriction_digest_results.filter((x) => x.restriction_digest_experiment_id === "xp08");
      r.forEach((x) => { x.virtual_digest_result = x.observed_result; });
      r[0].observed_result = "No digestion"; r[0].virtual_digest_result = "Digestion";
    });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    await expect(page.locator('table.list tbody tr[data-pid="p08"] .chip.warn', { hasText: "gel ≠ virtual" })).toHaveCount(1);
    await page.click("button.misbtn");
    await expect(page.locator('table.list tbody tr[data-pid="p08"]')).toHaveCount(1);
    const n = await page.locator("table.list tbody tr").count();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="listcsv"]')]);
    expect(dl.suggestedFilename()).toMatch(/^phages_\d{4}-\d\d-\d\d\.csv$/);
    const text = require("fs").readFileSync(await dl.path(), "utf8");
    expect(text.split("\r\n")[0]).toContain("Lab ID,Phage,Host,Cluster,Genome (bp),Sequence,Digest image,Digests,Digests checked,Redo,Gel differs from virtual");
    expect(text.trim().split("\r\n").length).toBe(n + 1);                         // the header and the rows left by the filter
    await page.click("button.misbtn");
    await page.evaluate(() => { location.hash = "#/phage/p08"; });
    await page.waitForSelector("table.dres");
    await expect(page.locator(".rstrip")).toHaveCount(0);                              // the table above each gel already gives the results
    await expect(page.locator(".rslegend")).toHaveCount(0);
  });
  test("Align to the gel photo: two clicks move and stretch the virtual gel", async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 1400 });
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await expect(page.locator('[data-act="align"]')).toBeDisabled();                  // needs a photo and a sequence
    const fasta = ">test genome\n" + "ACGT".repeat(3000) + "GGATCC" + "ACGT".repeat(3000) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator("#vgel svg")).toHaveCount(1);
    await page.setInputFiles('.imgblock [data-upload="gel"]', path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".savebar .msg")).toContainText("Saved with this digest");
    await page.addStyleTag({ content: "#guide{pointer-events:none !important} #gels .zoomwrap{min-height:420px}" });   // the test picture is tiny
    await page.click('[data-act="align"]');
    await expect(page.locator(".alignbar")).toContainText("step 1 of 2");
    const zw = page.locator("#gels .zoomwrap"), d1 = 120, d2 = 380;            // distances down the photo: the wells, then the 1 kb band
    let box = await zw.boundingBox();
    await page.mouse.click(box.x + 30, box.y + d1);
    await expect(page.locator(".alignbar")).toContainText("step 2 of 2");
    await expect(page.locator(".alignbar select")).toHaveValue("1000");
    box = await zw.boundingBox();
    await page.mouse.click(box.x + 30, box.y + d2);
    await expect(page.locator(".alignbar")).toHaveCount(0);
    await expect(page.locator(".savebar .msg")).toContainText("Aligned");
    const got = await page.evaluate(() => {
      const svg = document.querySelector("#vgel svg").getBoundingClientRect();
      const well = [...document.querySelectorAll("#vgel svg rect")].find((r) => r.getAttribute("rx") === "4").getBoundingClientRect().top;
      const band = [...document.querySelectorAll("#vgel svg rect")].find((r) => r.querySelector("title") && r.querySelector("title").textContent === "Ladder: 1,000 bp").getBoundingClientRect();
      const photo = document.querySelector("#gels .zoomwrap").getBoundingClientRect().top;   // the page shifts when the blue bar goes: measure from the photo
      return { well: well - photo, band: band.top + band.height / 2 - photo };
    });
    expect(Math.abs(got.well - d1)).toBeLessThanOrEqual(2);                           // the wells line up with the first click
    expect(Math.abs(got.band - d2)).toBeLessThanOrEqual(2);                           // and the 1 kb band with the second
  });
  test("a lab digest image can be added from the Lab digest panel, as a picture or as a PDF", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await expect(page.locator(".imgblock label.btn", { hasText: "Add a digest image" })).toBeVisible();
    await page.setInputFiles('.imgblock [data-upload="gel"]', path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".savebar .msg")).toContainText("Image uploaded (600 × 400");
    await expect(page.locator(".gp.photo label.greplace", { hasText: "Replace the digest image" })).toBeVisible();
    await page.setInputFiles('.gp.photo [data-upload="gel"]', path.join(__dirname, "fixtures", "gel-two-pages.pdf"));
    await expect(page.locator(".savebar .msg")).toContainText("Page 1 of the PDF's 2 pages was used");
    const up = await page.evaluate(() => [...window.__FILES__.keys()]);
    expect(up.length).toBe(2);
    expect(up.every((k) => /^digest-images\/p08\/xp08\/gel-\d+\.jpg$/.test(k))).toBe(true);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").gel_image_path`)).toMatch(/^p08\/xp08\/gel-\d+\.jpg$/);
  });
  test("an uploaded gel image is saved at once and dates an undated digest; the control screen is one click away", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await page.evaluate(() => { window.__DB__.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").experiment_date = null; });
    await page.reload(); await page.waitForSelector("table.results");
    await expect(page.locator(".savebar .msg")).toContainText("no gel image");
    await expect(page.locator(".savebar .msg")).toContainText("no date");
    await page.setInputFiles('.imgblock [data-upload="gel"]', path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".savebar .msg")).toContainText("Saved with this digest");
    await expect(page.locator(".savebar .msg")).toContainText("Date set to");
    const x = await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08")`);
    expect(x.gel_image_path).toMatch(/^p08\/xp08\/gel-\d+\.jpg$/);      // no click on Save was needed
    expect(x.experiment_date).toMatch(/^\d{4}-\d\d-\d\d$/);
    await page.locator('[data-ctlwhere="0"]').check();                              // a separate control image
    await expect(page.locator('.imgblock input[data-upload="control"]')).toBeAttached();
    await expect(page.locator(".imgblock label.gdate input[data-f='date']")).toBeVisible();   // the date sits beside the upload button
    await expect(page.locator(".tabs")).toHaveCount(0);                              // no separate Control tab to miss
    await page.locator('.imgblock button[data-tab="control"]').click();
    await expect(page.locator("h4")).toContainText("Control result for each enzyme");
    await page.click('.ctlhead button[data-tab="digest"]');
    await expect(page.locator("h4.step").nth(1)).toContainText("Results and gels");
  });
  test("the control can be marked as being on the digest image, and the control screen then shows that image", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    await page.setInputFiles('.imgblock [data-upload="gel"]', path.join(__dirname, "fixtures", "gel.png"));
    await expect(page.locator(".savebar .msg")).toContainText("Saved with this digest");
    await page.locator('[data-ctlwhere="1"]').check();
    await expect(page.locator('.imgblock input[data-upload="control"]')).toHaveCount(0);
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").control_on_same_gel`)).toBe(true);
    await page.locator('.imgblock button[data-tab="control"]').click();
    await expect(page.locator("#gels img").first()).toHaveAttribute("src", /p08\/xp08\/gel-\d+\.jpg/);
    await expect(page.locator("#gels label.btn", { hasText: "Add a separate control image" })).toBeVisible();
  });
  test("a gel added from the phage page dates its digest from the file", async ({ page }) => {
    await open(page, "#/phage/p08");
    const fs = require("fs"), os = require("os"), old = path.join(os.tmpdir(), "old-gel2.png");
    fs.copyFileSync(path.join(__dirname, "fixtures", "gel.png"), old); fs.utimesSync(old, new Date("2026-10-20T12:00:00"), new Date("2026-10-20T12:00:00"));
    const n = await db(page, `D.restriction_digest_experiments.length`);
    await page.setInputFiles("[data-replicate]", old);
    await expect.poll(() => db(page, `D.restriction_digest_experiments.length`)).toBe(n + 1);
    expect(await db(page, `D.restriction_digest_experiments[D.restriction_digest_experiments.length - 1].experiment_date`)).toBe("2026-10-20");
  });
  test("a PDF can be added as a replicate image from the phage page", async ({ page }) => {
    await open(page, "#/phage/p08");
    await page.setInputFiles("[data-replicate]", path.join(__dirname, "fixtures", "gel-two-pages.pdf"));
    await expect(page.locator(".imgbox")).toHaveCount(2);
    await expect(page.locator(".msg").first()).toContainText("Digest image added. Page 1 of the PDF");
  });
  test("the gel image zooms in and resets", async ({ page }) => {
    await open(page, "#/phage/p07/digest/xp07");      // Phage07 has a gel picture in the stand-in data
    await page.waitForSelector(".zoomwrap img");
    await page.click('[data-zoom="1"]');
    await expect(page.locator(".zoomwrap img")).toHaveAttribute("style", /scale\(1\.5\)/);
    await page.click('[data-zoom="0"]');
    await expect(page.locator(".zoomwrap img")).toHaveAttribute("style", /scale\(1\)/);
  });
});

test.describe("Analysis tab", () => {
  test("groups enzymes by site, sorts by a column, and remembers nothing between tests", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.main");
    expect(await cells(page.locator("table.main tr.r1 th.grp"))).toEqual(["G/C sites only", "A/T sites only", "G/C and A/T in the site"]);
    expect((await cells(page.locator("table.main tr.r2 th"))).map((t) => t.split(" ")[0])).toEqual(["BstUI", "HaeIII", "SacII", "SmaI", "DraI", "MseI", "BamHI", "EcoRI", "KpnI", "NspI", "SalI"]);
    await expect(page.locator("table.main tbody tr")).toHaveCount(11);
    await page.click('table.main th[data-asort="main:blocked"]');
    await expect(page.locator("table.main tbody tr").first().locator("td.nm")).toContainText("Phage06");   // 6 blocked
    await page.selectOption('[data-an="host"]', "Mycobacterium smegmatis mc2155");
    await expect(page.locator("table.main tbody tr")).toHaveCount(4);
  });
  test("Figure 2 labels the likely modification and marks weak A/T calls", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.fig2");
    await page.selectOption('[data-an="f2.f.call"]', "G/C");
    expect((await cells(page.locator("table.fig2 tbody tr td:first-child"))).sort()).toEqual(["Phage00", "Phage01", "Phage02", "Phage03"]);
    await page.selectOption('[data-an="f2.f.call"]', "A/T");
    const rows = await cells(page.locator("table.fig2 tbody tr"));
    expect(rows.length).toBe(2);
    expect(rows.find((r) => r.startsWith("Phage04"))).toContain("Genome-checked");
    expect(rows.find((r) => r.startsWith("Phage05"))).toContain("Weak: A/T sites unconfirmed");
    await page.selectOption('[data-an="f2.f.call"]', "G/C and A/T");
    expect(await cells(page.locator("table.fig2 tbody tr td:first-child"))).toEqual(["Phage06"]);
    await page.selectOption('[data-an="f2.f.call"]', "");
    await expect(page.locator("#gcat circle[fill-opacity]")).toHaveCount(11);   // every phage with results was tested with both kinds of enzyme
  });
  test("Figure 3 counts each pattern of blocked enzymes", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.fig3");
    const rows = await cells(page.locator("table.fig3 tbody tr"));
    expect(rows.length).toBe(3);
    expect(rows[0]).toMatch(/^BstUI \+ HaeIII \+ SacII \+ SmaI 4 4 G\/C 4 /);
    await page.fill('[data-ain="f3.f.q"]', "DraI");
    await expect(page.locator("table.fig3 tbody tr")).toHaveCount(2);
  });
  test("Figure 4 finds modification gene islands and sets them beside the digest call", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.fig4");
    await expect(page.locator('details[data-sec="fig4"] summary')).toContainText("5 of 5 found in 4 of 4 annotated genomes");
    const row = (name) => page.locator("table.fig4 tbody tr", { hasText: name });
    await expect(row("Phage00")).toContainText("Island");
    await expect(row("Phage00")).toContainText("Strong");
    await expect(row("Phage00")).toContainText("5,000–8,000");
    await expect(row("Phage00")).toContainText("DpdA / tRNA-guanine transglycosylase homologue (gene 7); QueC (gene 9); amidotransferase (Gat / ArcS) (gene 10)");
    await expect(row("Phage00")).toContainText("✓ agrees");
    await expect(row("Phage00").locator("svg.imap rect")).toHaveCount(4);          // three marker genes and the hypothetical gene between them
    await expect(row("Phage02")).toContainText("Supporting genes only");
    await expect(row("Phage02")).toContainText("not stated");                      // supporting genes alone predict no base
    await expect(row("Phage04")).toContainText("Single gene");
    await expect(row("Phage08")).toHaveCount(2);                                   // two core genes 28 kb apart are not one island
    await expect(row("Phage08").first()).toContainText("differs");
    await page.selectOption('[data-an="f4.f.kind"]', "Island");
    await expect(page.locator("table.fig4 tbody tr")).toHaveCount(2);
    await page.selectOption('[data-an="f4.f.kind"]', "");
    await page.fill('[data-ain="f4.f.gene"]', "methyl");
    await expect(page.locator("table.fig4 tbody tr")).toHaveCount(2);              // the DNA methyltransferase and the dCMP hydroxymethylase
  });
  test("the phage page summary names the phage's modification gene islands", async ({ page }) => {
    await open(page, "#/phage/p00");
    await expect(page.locator(".psum")).toContainText("island at 5,000–8,000 bp");
    await expect(page.locator(".psum")).toContainText("predicted G/C");
  });
  test("the view is remembered, can be cleared, and can be opened from a copied address", async ({ page, context }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.main");
    await page.selectOption('[data-an="min"]', "3");
    await expect(page.locator("table.main tbody tr")).toHaveCount(5);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("rudner.analysis")).min);
    expect(saved).toBe("3");
    const link = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("rudner.analysis")); return "#/analysis?v=" + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(s))))); });
    await page.click('[data-act="anreset"]');
    await expect(page.locator("table.main tbody tr")).toHaveCount(11);
    const p2 = await context.newPage();
    await open(p2, link);
    await p2.waitForSelector("table.main");
    await expect(p2.locator("table.main tbody tr")).toHaveCount(5);
  });
  test("ticked phages are added to the sequencing queue after a yes", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.main");
    await page.locator("table.main tbody tr").nth(1).locator("[data-asel]").check();
    await expect(page).toHaveURL(/#\/analysis$/);          // ticking does not open the phage
    await page.click('[data-act="queue"]');
    await page.click('[data-act="queueyes"]');
    await expect(page.locator(".anbar .msg").first()).toContainText("1 phage added to the sequencing queue");
    const rpc = await page.evaluate(() => window.__RPC__);
    expect(rpc[0][0]).toBe("queue_sequencing");
    expect(rpc[0][1].p_phage_ids).toEqual(["p01"]);
  });
  test("the table downloads as CSV", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.main");
    const [d] = await Promise.all([page.waitForEvent("download"), page.click('[data-adl="main.csv"]')]);
    expect(d.suggestedFilename()).toMatch(/^phage_digest_analysis_\d{4}-\d{2}-\d{2}\.csv$/);
  });
});

test.describe("Enzyme details", () => {
  test("an owner edits an enzyme's sensitivity note, and it appears in the phage summary", async ({ page }) => {
    await open(page, "#/enzymes");
    const row = page.locator("table.list tbody tr", { hasText: "SacII" }).last();
    await row.locator('[data-ze="edit"]').click();
    await page.fill('[data-zef="sens"]', "blocked by cytosine methylation");
    await page.click('[data-ze="save"]');
    expect(await db(page, `D.restriction_enzymes.find((z) => z.enzyme_name === "SacII").modification_sensitivity`)).toBe("blocked by cytosine methylation");
    await page.evaluate(() => { location.hash = "#/phage/p01"; });
    await expect(page.locator(".psum")).toContainText("SacII: blocked by cytosine methylation");
  });
});

test.describe("Data quality tab", () => {
  test("counts phages with a digest and how many are checked, for all, sequenced and unsequenced phages", async ({ page }) => {
    await open(page, "#/quality");
    await expect(page.locator("h2")).toHaveText("Data quality");
    const want = await db(page, `(() => { const ex = D.restriction_digest_experiments, by = {}; for (const x of ex) (by[x.phage_id] = by[x.phage_id] || []).push(x);
      const count = (keep) => { const o = { n: 0, checked: 0, todo: 0, none: 0 }; for (const p of D.phage_catalog_public) { if (!keep(p)) continue; o.n++; const d = by[p.phage_id] || []; if (!d.length) o.none++; else if (d.every((x) => x.results_checked)) o.checked++; else o.todo++; } return o; };
      return [count(() => true), count((p) => !!p.genome_length_bp), count((p) => !p.genome_length_bp)]; })()`);
    expect(want[0]).toEqual({ n: 12, checked: 1, todo: 10, none: 1 });
    const rows = page.locator('details[data-sec="q1"] .qrow');
    await expect(rows).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const text = (await rows.nth(i).innerText()).replace(/\s+/g, " ");
      expect(text).toContain(`${want[i].n} phages`);
      expect(text).toContain(`Checked ${want[i].checked} `);
      expect(text).toContain(`not yet checked ${want[i].todo} `);
      expect(text).toContain(`No digest ${want[i].none} `);
    }
    expect(want[1].n + want[2].n).toBe(12);
    await expect(page.locator("header nav a.on")).toHaveText("Data quality");
    for (const k of ["q2", "q3", "q4", "q5"]) await expect(page.locator(`details[data-sec="${k}"]`)).toBeVisible();
    const nres = await db(page, "D.restriction_digest_results.filter((r) => r.observed_result).length");
    await expect(page.locator('details[data-sec="q3"] summary')).toContainText(`${nres} results`);
    const perEnzyme = await cells(page.locator('details[data-sec="q3"] tbody tr td:nth-child(2)'));
    expect(perEnzyme.reduce((a, b) => a + Number(b), 0)).toBe(nres);
  });

  test("a count opens the Phages tab showing those phages", async ({ page }) => {
    await open(page, "#/quality");
    await page.locator('details[data-sec="q1"] .qrow').first().locator("a", { hasText: "not yet checked" }).click();
    await expect(page.locator("table.list tbody tr")).toHaveCount(10);
    await expect(page.locator('select[data-lf="digest"]')).toHaveValue("tocheck");
  });
});

test.describe("Scrolling tables", () => {
  test("the Phages tab lists every phage in a box fifteen rows tall by default, with no page buttons", async ({ page }) => {
    await open(page, "#/");
    await expect(page.locator("table.list tbody tr")).toHaveCount(12);
    await expect(page.locator("button[data-page]")).toHaveCount(0);
    await expect(page.locator(".pager")).toContainText("12 of 12 phages");
    const m = () => page.evaluate(() => { const b = document.querySelector(".listbox"), t = b.querySelector("table"); return { box: b.clientHeight, head: t.tHead.offsetHeight, row: t.tBodies[0].rows[0].offsetHeight, scrolls: b.scrollHeight > b.clientHeight + 4, top: getComputedStyle(t.tHead.rows[0].cells[0]).position }; });
    await expect(page.locator("select[data-lrows]")).toHaveValue("15");
    let x = await m();
    expect(x.scrolls).toBe(false);                      // twelve phages fit in fifteen rows
    expect(x.top).toBe("sticky");
    await page.selectOption("select[data-lrows]", "10");
    x = await m();
    expect(Math.abs(x.box - (x.head + 10 * x.row))).toBeLessThan(6);
    expect(x.scrolls).toBe(true);
    await page.selectOption("select[data-lrows]", "20");
    x = await m();
    expect(x.scrolls).toBe(false);                      // twelve phages fit in twenty rows
    await page.selectOption("select[data-lrows]", "fit");
    await expect(page.locator(".listbox")).toBeVisible();
  });

  test("one search box finds a phage by name, lab ID, host or cluster", async ({ page }) => {
    await open(page, "#/");
    const p = await db(page, "D.phage_catalog_public[5]");
    await page.fill('input[data-lf="q"]', p.phage_name.toUpperCase());
    await expect(page.locator("table.list tbody tr")).toHaveCount(1);
    await expect(page.locator('input[data-lf="q"]')).toBeFocused();
    await page.fill('input[data-lf="q"]', "AZ1");                                    // a subcluster
    const n = await db(page, "D.phage_catalog_public.filter((x) => x.phagesdb_subcluster === 'AZ1').length");
    await expect(page.locator("table.list tbody tr")).toHaveCount(n);
    await page.click('[data-act="clearfilters"]');
    await expect(page.locator("table.list tbody tr")).toHaveCount(12);
  });

  test("filters, sort order and scroll position are kept when coming back from a phage", async ({ page }) => {
    await open(page, "#/");
    await page.selectOption("select[data-lrows]", "10");       // twelve phages, two more than the box then shows
    await page.locator("th[data-sort]").first().click();
    const order = await cells(page.locator("table.list tbody tr td:first-child"));
    await page.evaluate(() => { const b = document.querySelector(".listbox"); b.scrollTop = 40; b.dispatchEvent(new Event("scroll")); });
    expect(await page.evaluate(() => document.querySelector(".listbox").scrollTop)).toBe(40);
    await page.locator("table.list tbody tr").nth(5).locator("td").nth(2).click();
    await page.waitForSelector(".savebar");
    await page.goBack();
    await expect(page.locator("table.list tbody tr")).toHaveCount(12);
    expect(await cells(page.locator("table.list tbody tr td:first-child"))).toEqual(order);
    expect(await page.evaluate(() => document.querySelector(".listbox").scrollTop)).toBe(40);
    // the filters and sort order are also remembered in the browser for the next visit
    await page.selectOption('select[data-lf="digest"]', "tocheck");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("rudner.phages2")));
    expect(saved.filters.digest).toBe("tocheck");
    expect(saved.sort).toEqual({ k: "name", dir: 1 });
    expect(saved.rows).toBe("10");
    await page.evaluate(() => localStorage.clear());
  });

  test("Check next digest opens the first one in the list that needs checking", async ({ page }) => {
    await open(page, "#/");
    await page.locator("th[data-sort]").first().click();   // names Z to A
    const first = await page.evaluate(() => [...document.querySelectorAll("table.list tbody tr")].map((r) => r.dataset.pid).find((id) => (window.__DB__.restriction_digest_experiments.some((e) => e.phage_id === id && !e.results_checked))));
    await expect(page.locator(".pager")).toContainText("10 to check in this list");
    await page.click('[data-act="checknext"]');
    await expect(page).toHaveURL(new RegExp(`#/phage/${first}/digest/x${first}$`));
  });

  test("a PhagesDB link in the list opens a new tab without opening the phage", async ({ page, context }) => {
    await open(page, "#/");
    const link = page.locator("table.list tbody tr").first().locator("a.pdbx");
    await expect(link).toHaveAttribute("href", /^https:\/\/phagesdb\.org\/phages\/.+\/$/);
    await context.route("https://phagesdb.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>stub</title>" }));
    const [popup] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await popup.close();
    await expect(page).toHaveURL(/#\/$/);                  // still on the list
  });

  test("the Analysis table shows every phage in one scrolling box", async ({ page }) => {
    await open(page, "#/analysis");
    await page.waitForSelector("table.main");
    await expect(page.locator("button[data-anpage]")).toHaveCount(0);
    const n = await page.locator("table.main tbody tr").count();
    await expect(page.locator(".pager")).toContainText(`${n} of ${n} phages with results`);
    await page.selectOption('select[data-an="size"]', "10");
    const x = await page.evaluate(() => { const b = document.querySelector(".tablescroll.tall"), t = b.querySelector("table"); return { box: b.clientHeight, want: t.tHead.offsetHeight + 10 * t.tBodies[0].rows[0].offsetHeight, scrolls: b.scrollHeight > b.clientHeight + 4 }; });
    expect(Math.abs(x.box - x.want)).toBeLessThan(6);
    expect(x.scrolls).toBe(true);
    await page.locator('th[data-asort="main:blocked"]').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(200);
    await page.locator('th[data-asort="main:blocked"]').click();      // sorting does not move the page
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
  });

  test("the phage page says where the genome sequence comes from", async ({ page }) => {
    await open(page, "#/");
    await page.evaluate(() => {
      window.__DB__.phage_workflow_status_public.push({ phage_id: "p02", selected_assembly_id: "asm-2", assembly_label: "Flye + Medaka (pipeline)", fasta_download_url: null, circularized: false });
      window.__FILES__.set("genome-fasta/assemblies/asm-2.fasta", ">g\nACGT\n");
      window.__FILES__.set("genome-fasta/p08.fasta", ">t\nACGT\n");
    });
    const go = (id) => page.evaluate((h) => { location.hash = h; }, `#/phage/${id}`);
    await go("p02");
    await expect(page.locator("p.gsrc")).toContainText("Rudner Lab database: Flye + Medaka (pipeline), linear");
    await go("p08");
    await expect(page.locator("p.gsrc")).toContainText("temporary upload on this site");
    await go("p05");
    await expect(page.locator("p.gsrc")).toContainText(/PhagesDB|none recorded/);
  });
});

test.describe("Digest page: enzyme list", () => {
  test("the enzyme tick-boxes stay in alphabetical order, an enzyme can be removed from the results, and the guide line starts on", async ({ page }) => {
    await open(page, "#/phage/p00");
    await page.locator('a.btn, button', { hasText: "Edit" }).first().click();
    await page.waitForSelector("table.results");
    await expect(page.locator("input[data-guide]")).toBeChecked();
    await expect(page.locator("#guide")).toBeVisible();
    const names = () => page.evaluate(() => [...document.querySelectorAll(".picks label.pick input[data-pick]")].map((i) => i.closest("label").querySelector("b").textContent));
    const heads = () => page.evaluate(() => [...document.querySelectorAll("table.results thead th:not(.un) .mv")].map((s) => s.childNodes[1].textContent.trim()));
    await page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
    const before = await names();
    expect(before).toEqual(before.slice().sort((a, b) => a.localeCompare(b)));
    const h0 = await heads();
    expect(h0.length).toBeGreaterThan(2);
    // remove the second enzyme with its ✕
    await page.locator("table.results thead th:not(.un)").nth(2).locator("button.rm").click();
    const h1 = await heads();
    expect(h1).toEqual(h0.filter((n) => n !== h0[1]));
    await page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
    expect(await names()).toEqual(before);   // the unticked enzyme has not moved
    const box = page.locator(".picks label.pick", { has: page.locator("b", { hasText: new RegExp("^" + h0[1] + "$") }) }).locator("input");
    await expect(box).not.toBeChecked();
  });
});

test.describe("Genome upload and checking order", () => {
  test("an uploaded genome can be marked circular, and a protein file is refused", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    const protein = ">gp1 capsid\n" + "MKTLLEDFQRWSPIVHYNAG".repeat(80) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "proteins.faa.txt", mimeType: "text/plain", buffer: Buffer.from(protein) });
    await expect(page.locator(".msg").first()).toContainText("looks like protein");
    expect(await page.evaluate(() => window.__FILES__.size)).toBe(0);
    const fasta = ">test genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    const line = page.locator(".card > p.sub").first();
    await expect(line).toContainText("linear");
    await page.click('[data-act="topo"]');
    await expect(line).toContainText("circular.");
    await expect(page.locator('[data-act="topo"]')).toHaveText("Change to linear");
    expect(await page.evaluate(() => window.__FILES__.get("genome-fasta/p08.fasta").split("\n")[0])).toBe(">test genome topology=circular");
    await page.click('[data-act="topo"]');
    await expect(line).toContainText("linear.");
    expect(await page.evaluate(() => window.__FILES__.get("genome-fasta/p08.fasta").split("\n")[0])).toBe(">test genome topology=linear");
  });

  test("a header that says circular is read on upload", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    const fasta = ">contig_1 length=2406 circular=true\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.setInputFiles("[data-genomeup]", { name: "p08.fasta", mimeType: "text/plain", buffer: Buffer.from(fasta) });
    await expect(page.locator(".card > p.sub").first()).toContainText("circular.");
  });

  test("Next follows the order and filters of the Phages tab", async ({ page }) => {
    await open(page, "#/");
    await page.selectOption('select[data-lf="digest"]', "tocheck");
    // the list starts with the newest lab ID first
    const ids = await page.evaluate(() => [...document.querySelectorAll("table.list tbody tr")].map((r) => r.dataset.pid));
    expect(ids.length).toBe(10);
    expect(ids).not.toEqual(ids.slice().sort());            // not the order of the catalogue
    await page.locator("table.list tbody tr").first().click();                 // straight onto the digest
    await page.waitForSelector(".savebar");
    await page.click('.savebar [data-act="savenext"]');
    await expect(page).toHaveURL(new RegExp(`#/phage/${ids[1]}/digest/x${ids[1]}$`));
    await page.click('.savebar [data-act="savenext"]');
    await expect(page).toHaveURL(new RegExp(`#/phage/${ids[2]}/digest/x${ids[2]}$`));
  });

  test("the digest count and its 'to check' label share one line", async ({ page }) => {
    await open(page, "#/");
    const ws = await page.locator("table.list tbody tr").nth(1).locator("td").last().evaluate((td) => getComputedStyle(td).whiteSpace);
    expect(ws).toBe("nowrap");
  });
});

test.describe("Genome from the lab database", () => {
  test("the selected assembly's stored sequence is used before a temporary upload, with the assembly's topology", async ({ page }) => {
    await open(page, "#/");
    const genome = ">p08 annotated genome\n" + "ACGT".repeat(300) + "GGATCC" + "ACGT".repeat(300) + "\n";
    await page.evaluate((g) => {
      window.__DB__.phage_workflow_status_public.push({ phage_id: "p08", selected_assembly_id: "asm-8", assembly_label: "Flye + Medaka (pipeline)", assembly_sha256: "abc", fasta_download_url: null, circularized: true });
      window.__FILES__.set("genome-fasta/assemblies/asm-8.fasta", g);
      window.__FILES__.set("genome-fasta/p08.fasta", ">old temporary upload\n" + "A".repeat(1500) + "\n");
    }, genome);
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    const line = page.locator(".card > p.sub").first();
    await expect(line).toContainText("Flye + Medaka (pipeline)");
    await expect(line).toContainText("2,406 bp");
    await expect(line).toContainText("circular.");
    await expect(page.locator("table.results tbody tr").nth(1).locator("td:not(.un)").first()).toContainText("1 cut");   // BamHI
    await expect(page.locator("[data-genomeup]")).toHaveCount(0);     // no stopgap upload once the database's copy is in use
    await expect(page.locator('[data-act="topo"]')).toHaveCount(0);
  });
});

test.describe("Phage page title", () => {
  test("the phage name links to its PhagesDB page, except for Staphylococcus phages", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => { const c = window.__DB__.phage_catalog_public; c[3].host_genus = "Staphylococcus"; c[4].phage_name = "Asiskî"; });
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    const name = await db(page, "D.phage_catalog_public[2].phage_name");
    const go = (id) => page.evaluate((h) => { location.hash = h; }, `#/phage/${id}`);
    await go("p02");
    const link = page.locator("h2 a.pdb");
    await expect(link).toHaveAttribute("href", `https://phagesdb.org/phages/${name}/`);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toContainText(name);
    await go("p04");
    await expect(link).toHaveAttribute("href", "https://phagesdb.org/phages/Asiski/");   // the accent is dropped in the address
    await expect(link).toContainText("Asiskî");
    await go("p03");
    await expect(page.locator(".phead h2")).toContainText(await db(page, "D.phage_catalog_public[3].phage_name"));
    await expect(page.locator("h2 a.pdb")).toHaveCount(0);
  });
});

// A made-up PhagesDB address that answers with one of the fixture files, readable from another site
const PDB = "https://phagesdb.org/media/digestPics/";
async function serve(page, name, fixture) {
  await page.route(PDB + name, (r) => (fixture ? r.fulfill({ status: 200, contentType: "application/octet-stream", headers: { "access-control-allow-origin": "*" }, body: require("fs").readFileSync(path.join(__dirname, "fixtures", fixture)) }) : r.abort()));
}

test.describe("Default order and TIFF images", () => {
  test("the Phages tab starts with the most recent Rudner Lab ID", async ({ page }) => {
    await open(page, "#/");
    const ids = await cells(page.locator("table.list tbody tr td:nth-child(2)"));
    expect(ids.length).toBe(12);
    expect(ids).toEqual(ids.slice().sort().reverse());
    await expect(page.locator("th[data-sort]").nth(1).locator(".arrow")).toHaveText("▼");
  });

  for (const name of ["gel16.tif", "gel16-deflate.tif", "gel8.tif"]) {
    test(`a TIFF gel (${name}) is converted and stored as a JPEG`, async ({ page }) => {
      await open(page, "#/phage/p11");
      await page.waitForSelector(".phead");
      await page.setInputFiles("[data-replicate]", path.join(__dirname, "fixtures", name));
      await expect(page.locator(".msg").first()).toContainText("TIFF was converted");
      const stored = await page.evaluate(() => [...window.__FILES__.keys()].filter((k) => k.startsWith("digest-images/")));
      expect(stored.length).toBe(1);
      expect(stored[0]).toMatch(/\.jpg$/);
    });
  }

  test("a 16-bit TIFF that uses little of its range is stretched so the bands show", async ({ page }) => {
    await serve(page, "A_Digest.tif", "gel16.tif");
    await open(page, "#/");
    const r = await page.evaluate(async () => {
      const buf = await (await fetch("https://phagesdb.org/media/digestPics/A_Digest.tif")).arrayBuffer();
      await new Promise((res, rej) => { const a = document.createElement("script"); a.src = "js/vendor/pako_inflate.min.js"; a.onload = () => { const b = document.createElement("script"); b.src = "js/vendor/UTIF.js"; b.onload = res; b.onerror = rej; document.head.appendChild(b); }; a.onerror = rej; document.head.appendChild(a); });
      const ifd = window.UTIF.decode(buf)[0]; window.UTIF.decodeImage(buf, ifd);
      const plain = window.UTIF.toRGBA8(ifd); let pmax = 0; for (let i = 0; i < plain.length; i += 4) pmax = Math.max(pmax, plain[i]);
      return { w: ifd.width, h: ifd.height, bits: ifd.t258[0], plainMax: pmax };
    });
    expect(r).toMatchObject({ w: 320, h: 240, bits: 16 });
    expect(r.plainMax).toBeLessThan(20);          // without stretching, this gel would look black
  });

  test("a phage record's TIFF image is converted and shown on the phage and digest pages", async ({ page }) => {
    await serve(page, "A_Digest.tif", "gel16.tif"); await serve(page, "B_Digest.pdf", "gel-two-pages.pdf"); await serve(page, "Missing_Digest.tif", null);
    await open(page, "#/");
    await page.addInitScript((base) => { const c = window.__DB__.phage_catalog_public; c[6].restriction_digest_image_url = base + "A_Digest.tif"; c[5].restriction_digest_image_url = base + "Missing_Digest.tif"; c[4].restriction_digest_image_url = base + "B_Digest.pdf"; }, PDB);
    await page.reload();
    await page.waitForSelector("table.list tbody tr");
    const go = (h) => page.evaluate((x) => { location.hash = x; }, h);
    await go("#/phage/p06");
    const img = page.locator(".imgbox img").first();
    await expect(img).toHaveAttribute("src", /^blob:/);
    const px = await img.evaluate(async (el) => { await el.decode(); const c = document.createElement("canvas"); c.width = el.naturalWidth; c.height = el.naturalHeight; const g = c.getContext("2d"); g.drawImage(el, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let max = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { max = Math.max(max, d[i]); sum += d[i]; } return { w: c.width, h: c.height, max, mean: sum / (d.length / 4) }; });
    expect(px).toMatchObject({ w: 320, h: 240 });
    expect(px.max).toBeGreaterThan(200);          // bands are bright
    expect(px.mean).toBeLessThan(90);             // the background stays dark
    await go("#/phage/p06/digest/xp06");
    await expect(page.locator(".zoomwrap img.big")).toHaveAttribute("src", /^blob:/);
    await expect(page.locator("#gels")).toContainText("Open the original TIFF");
    await go("#/phage/p04");                         // a PDF address is converted the same way
    await expect(page.locator(".imgbox img").first()).toHaveAttribute("src", /^blob:/);
    await go("#/phage/p05");                         // one that cannot be fetched says so and links to the original
    await expect(page.locator(".imgbox .note.warn")).toContainText("can't be shown here");
    await expect(page.locator(`.imgbox .note.warn a[href="${PDB}Missing_Digest.tif"]`)).toHaveCount(1);
  });
});

test.describe("Figure 2: plot, filter panel and table", () => {
  const ready = async (page) => { await open(page, "#/analysis"); await page.waitForSelector("table.fig2"); };
  const dots = (page) => page.locator("#gcat circle[data-pid]");

  test("the table's controls sit under the plot, and the filter panel beside it filters both", async ({ page }) => {
    await ready(page);
    const fig = page.locator('details[data-sec="fig2"]');
    // order on the page: plot, then the Rows shown control, then the table
    const y = await fig.evaluate((d) => ({ plot: d.querySelector("#gcat").getBoundingClientRect().bottom, rows: d.querySelector('select[data-an="f2.size"]').getBoundingClientRect().top, table: d.querySelector("table.fig2").getBoundingClientRect().top, panelLeft: d.querySelector(".f2panel").getBoundingClientRect().left, plotRight: d.querySelector("#gcat").getBoundingClientRect().right }));
    expect(y.rows).toBeGreaterThan(y.plot);
    expect(y.table).toBeGreaterThan(y.rows);
    expect(y.panelLeft).toBeGreaterThan(y.plotRight);            // the panel uses the space to the right of the plot
    await expect(fig.locator("table.fig2 tr.filters")).toHaveCount(0);
    await expect(fig).not.toContainText("Show first");
    const all = await dots(page).count();
    expect(all).toBe(11);
    await expect(fig.locator("table.fig2 tbody tr")).toHaveCount(11);     // every phage is in the table; the box scrolls
    const host = await db(page, "(() => { const p = D.phage_catalog_public[1]; return [p.host_genus, p.host_species, p.host_strain].filter(Boolean).join(' '); })()");
    const opts = await page.locator('select[data-an="f2.f.host"] option').allInnerTexts();
    expect(opts[0]).toBe("all"); expect(opts.length).toBeGreaterThan(2);
    await page.selectOption('select[data-an="f2.f.host"]', { index: 1 });
    const n = await fig.locator("table.fig2 tbody tr").count();
    expect(n).toBeLessThan(11); expect(n).toBeGreaterThan(0);
    await expect(dots(page)).toHaveCount(n);
    await expect(fig.locator(".scatter")).toContainText(`the filters leave ${n} of 11 phages`);
    await expect(fig.locator(".f2panel")).toContainText(`${n} of 11 phages match`);
    await page.selectOption('select[data-an="f2.f.chk"]', "yes");          // only Phage00 has a checked digest
    const checked = await cells(fig.locator("table.fig2 tbody tr td:first-child"));
    expect(checked.every((x) => x === "Phage00")).toBe(true);
    await page.click('[data-act="f2clear"]');
    await expect(dots(page)).toHaveCount(11);
    await expect(page.locator('[data-act="f2clear"]')).toBeDisabled();
    await page.selectOption('select[data-an="f2.f.chk"]', "yes");
    await expect(fig.locator("table.fig2 tbody tr")).toHaveCount(1);
    await expect(fig.locator("table.fig2 tbody tr td").first()).toHaveText("Phage00");
    await page.selectOption('select[data-an="f2.f.chk"]', "no");
    await expect(fig.locator("table.fig2 tbody tr")).toHaveCount(10);
    await page.click('[data-act="f2clear"]');
    await page.selectOption('select[data-an="f2.f.cluster"]', "AZ");
    const az = await db(page, "D.phage_catalog_public.filter((p) => p.phagesdb_cluster === 'AZ' && D.restriction_digest_experiments.some((e) => e.phage_id === p.phage_id)).length");
    await expect(fig.locator("table.fig2 tbody tr")).toHaveCount(az);
  });

  test("the dots can be coloured by another property, and the choice survives Clear filters", async ({ page }) => {
    await ready(page);
    const lgd = page.locator(".f2panel .lgd");
    await expect(page.locator("#gcat")).not.toContainText("Host genus");            // the legend is in the panel, not in the plot
    await expect(lgd).toContainText("Arthrobacter");
    const fills = async () => new Set(await dots(page).evaluateAll((cs) => cs.map((c) => c.getAttribute("fill"))));
    const byHost = await fills();
    await page.selectOption('select[data-an="f2.f.color"]', "call");
    await expect(lgd).toContainText("G/C (4)");
    const byCall = await fills();
    expect([...byCall].sort()).not.toEqual([...byHost].sort());
    expect(byCall.has("#0072B2")).toBe(true);                       // the G/C colour
    await page.selectOption('select[data-an="f2.f.chk"]', "no");
    await page.click('[data-act="f2clear"]');
    await expect(page.locator('select[data-an="f2.f.color"]')).toHaveValue("call");
    await page.selectOption('select[data-an="f2.f.color"]', "chk");
    await expect(lgd).toContainText("not yet checked (10)");
  });

  test("pointing at a row marks its dot, and pointing at a dot marks its row", async ({ page }) => {
    await ready(page);
    const row = page.locator("table.fig2 tbody tr").nth(2), pid = await row.getAttribute("data-pid");
    await row.hover();
    await expect(page.locator(`#gcat circle[data-pid="${pid}"]`)).toHaveClass(/hl/);
    await expect(page.locator("#gcat circle.hl")).toHaveCount(1);
    const last = page.locator("table.fig2 tbody tr").last(), lastPid = await last.getAttribute("data-pid");
    await page.locator(`#gcat circle[data-pid="${lastPid}"]`).hover({ force: true });
    await expect(last).toHaveClass(/hl/);
    await expect(page.locator("table.fig2 tr.hl")).toHaveCount(1);
    const inView = await last.evaluate((r) => { const b = r.closest(".listbox"); return r.offsetTop + r.offsetHeight <= b.scrollTop + b.clientHeight + 1; });
    expect(inView).toBe(true);                                       // the box scrolled to the row
    await page.locator("h2").first().hover();
    await expect(page.locator("#gcat circle.hl, table.fig2 tr.hl")).toHaveCount(0);
  });

  test("Figures 3 and 4 list every row in a scrolling box", async ({ page }) => {
    await ready(page);
    for (const f of ["f3", "f4"]) {
      const sel = page.locator(`select[data-an="${f}.size"]`);
      await expect(sel).toHaveValue("15");
      expect(await sel.locator("option").allInnerTexts()).toEqual(["10", "15", "20", "40", "fit the window"]);
    }
    await expect(page.locator('details[data-sec="fig3"] .listbox')).toHaveCount(1);
    await expect(page.locator('details[data-sec="fig4"] .listbox table.fig4 tbody tr')).toHaveCount(5);
    for (const f of ["fig3", "fig4"]) await expect(page.locator(`details[data-sec="${f}"]`)).not.toContainText("first 15");
  });
});

test.describe("Figure 2: strips, counts and labels", () => {
  // p07 loses its A/T-site results, p08 its G/C-site results, and p09 keeps only a blocked mixed-site enzyme
  const reshape = () => {
    const D = window.__DB__, grp = (z) => (/^[GCS]+$/i.test(z.recognition_sequence) ? "gc" : /^[ATW]+$/i.test(z.recognition_sequence) ? "at" : "both");
    const g = new Map(D.restriction_enzymes.map((z) => [z.restriction_enzyme_id, grp(z)]));
    const drop = (pid, kinds) => { D.restriction_digest_results = D.restriction_digest_results.filter((r) => !(r.restriction_digest_experiment_id === "x" + pid && kinds.includes(g.get(r.restriction_enzyme_id)))); };
    drop("p07", ["at"]); drop("p08", ["gc"]); drop("p09", ["gc", "at"]);
    const mixed = D.restriction_digest_results.find((r) => r.restriction_digest_experiment_id === "xp09"); mixed.observed_result = "No digestion"; mixed.virtual_result = null;
  };
  const ready = async (page) => { await open(page, "#/"); await page.addInitScript(reshape); await page.reload(); await page.evaluate(() => { location.hash = "#/analysis"; }); await page.waitForSelector("table.fig2"); };

  test("phages tested with only one kind of enzyme sit in a strip beside the plot", async ({ page }) => {
    await ready(page);
    const box = await page.locator("#gcat").evaluate((svg) => { const r = [...svg.querySelectorAll("rect")], sq = r[1], strips = [...svg.querySelectorAll("rect.strip")].map((x) => ({ x: +x.getAttribute("x"), y: +x.getAttribute("y"), w: +x.getAttribute("width"), h: +x.getAttribute("height") })); return { sq: { x: +sq.getAttribute("x"), y: +sq.getAttribute("y"), w: +sq.getAttribute("width"), h: +sq.getAttribute("height") }, strips }; });
    expect(box.strips.length).toBe(2);
    const at = (pid) => page.locator(`#gcat circle[data-pid="${pid}"]`).evaluate((c) => ({ x: +c.getAttribute("cx"), y: +c.getAttribute("cy") }));
    const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    const below = box.strips.find((b) => b.y > box.sq.y + box.sq.h - 1), left = box.strips.find((b) => b.x < box.sq.x);
    expect(inside(await at("p07"), below)).toBe(true);          // no A/T-site enzyme tested
    expect(inside(await at("p08"), left)).toBe(true);           // no G/C-site enzyme tested
    expect(inside(await at("p01"), box.sq)).toBe(true);
    await expect(page.locator('#gcat circle[data-pid="p09"]')).toHaveCount(0);   // mixed-site enzymes only: not plotted
    await expect(page.locator("#gcat")).toContainText("A/T not tested");
    await expect(page.locator("#gcat")).toContainText("G/C not tested");
    await expect(page.locator(".scatter p.tiny")).toContainText("10 phages plotted; 2 of them in the grey strips, tested with only one kind of enzyme; 1 tested with mixed-site enzymes only is not plotted");
    // corner labels replace the long reading guide
    await expect(page.locator("#gcat")).toContainText("both kinds");
    await expect(page.locator(".scatter p.tiny")).not.toContainText("Lower right");
  });

  test("every dot stays inside the plot, even at 0% and 100%", async ({ page }) => {
    await ready(page);
    const r = await page.locator("#gcat").evaluate((svg) => { const sq = svg.querySelectorAll("rect")[1], x0 = +sq.getAttribute("x"), y0 = +sq.getAttribute("y"), w = +sq.getAttribute("width"), pad = 16;
      const pts = [...svg.querySelectorAll("circle[data-pid]")].map((c) => ({ x: +c.getAttribute("cx"), y: +c.getAttribute("cy") })).filter((p) => p.x >= x0 && p.y <= y0 + w);
      return { n: pts.length, minX: Math.min(...pts.map((p) => p.x)) - (x0 + pad), maxX: Math.max(...pts.map((p) => p.x)) - (x0 + w - pad), minY: Math.min(...pts.map((p) => p.y)) - (y0 + pad), maxY: Math.max(...pts.map((p) => p.y)) - (y0 + w - pad) }; });
    expect(r.n).toBeGreaterThan(5);
    expect(r.minX).toBeGreaterThanOrEqual(0); expect(r.maxX).toBeLessThanOrEqual(0);     // between the 0% and 100% grid lines
    expect(r.minY).toBeGreaterThanOrEqual(0); expect(r.maxY).toBeLessThanOrEqual(0);
  });

  test("a phage with only a mixed-site enzyme blocked is labelled, and empty evidence shows a dash", async ({ page }) => {
    await ready(page);
    const row = page.locator('table.fig2 tr[data-pid="p09"]');
    await expect(row.locator("td").nth(7)).toHaveText("Mixed sites only");
    await expect(row.locator("td").nth(8)).toHaveText("–");
    await expect(page.locator('select[data-an="f2.f.call"] option', { hasText: "Mixed sites only" })).toHaveCount(1);
  });

  test("the header counts follow the filters, and active filters are marked", async ({ page }) => {
    await ready(page);
    const sum = page.locator('details[data-sec="fig2"] summary');
    await expect(sum).toContainText("of 11 phages)");
    await expect(page.locator(".f2panel .on")).toHaveCount(0);
    await page.selectOption('select[data-an="f2.f.call"]', "G/C");
    const n = await page.locator("table.fig2 tbody tr").count();
    await expect(sum).toContainText(`of the ${n} phages the filters leave: G/C ${n} · A/T 0 · both 0; 11 phages in all`);
    await expect(page.locator(".f2panel .on")).toHaveCount(1);
    await expect(page.locator('select[data-an="f2.f.call"]')).toHaveClass(/on/);
    await page.click('[data-act="f2clear"]');
    await expect(sum).toContainText("of 11 phages)");
    await expect(page.locator(".f2panel .on")).toHaveCount(0);
  });

  test("the downloaded plot carries its legend", async ({ page }) => {
    await ready(page);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-adl="f2s.png"]')]);
    expect(dl.suggestedFilename()).toMatch(/^gc_at_plot_.*\.png$/);
    const size = require("fs").statSync(await dl.path()).size;
    expect(size).toBeGreaterThan(5000);
  });
});

test.describe("Phages table: genome column", () => {
  test("the heading carries the unit and the values are plain numbers", async ({ page }) => {
    await open(page, "#/");
    const heads = await page.locator("table.list thead tr").first().locator("th").allInnerTexts();
    const i = heads.findIndex((h) => h.trim().startsWith("Genome (bp)"));
    expect(i).toBeGreaterThan(-1);
    const vals = await cells(page.locator(`table.list tbody tr td:nth-child(${i + 1})`));
    expect(vals.some((v) => /^\d{1,3}(,\d{3})+$/.test(v))).toBe(true);
    expect(vals.every((v) => /^\d{1,3}(,\d{3})*$/.test(v) || v === "no sequence")).toBe(true);
  });
});

test.describe("Preset lists on the digest page", () => {
  test("each preset shows its enzymes, marks what differs, and flags the one in use", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => { window.__DB__.restriction_enzyme_presets.push({ restriction_enzyme_preset_id: "pre2", preset_name: "GC-rich 2", lane_layout: ["L", "U", "e0", "e1", "e4"] }); });
    await page.reload();
    await page.evaluate(() => { location.hash = "#/phage/p11"; });
    await page.locator("[data-replicate]").waitFor({ state: "attached" });
    await page.evaluate(() => { location.hash = "#/phage/p11/digest/new"; });
    await page.waitForSelector(".pcards");
    await page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
    const names = await db(page, "Object.fromEntries(D.restriction_enzymes.map((z) => [z.restriction_enzyme_id, z.enzyme_name]))");
    const cards = page.locator(".pcard");
    await expect(cards).toHaveCount(2);
    const first = cards.filter({ hasText: "GC-rich" }).first();
    expect(await first.locator(".planes .pl").allInnerTexts()).toEqual([names.e0, names.e7, names.e4]);   // enzymes only: no Ladder or Uncut
    await expect(page.locator(".pintro")).toHaveText("Preset lists");
    await expect(first).toContainText("3 enzymes");
    // e7 is only in the first list and e1 only in the second: those are the marked ones
    expect(await first.locator(".pl.diff").allInnerTexts()).toEqual([names.e7]);
    expect(await cards.nth(1).locator(".pl.diff").allInnerTexts()).toEqual([names.e1]);
    await expect(page.locator(".pcard.used")).toHaveCount(0);
    await cards.nth(1).locator("[data-preset]").click();
    await page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
    await expect(page.locator(".pcard.used")).toHaveCount(1);
    await expect(page.locator(".pcard.used")).toContainText("GC-rich 2");
    await expect(page.locator(".pcard.used")).toContainText("in use");
    expect(await page.evaluate(() => [...document.querySelectorAll("table.results thead th:not(.un) .mv")].map((s) => s.childNodes[1].textContent.trim()))).toEqual([names.e0, names.e1, names.e4]);
    await expect(page.locator('details[data-sec="enz"] > summary')).toContainText("Ladder, Uncut");   // applying a preset still adds the ladder and uncut lanes
  });
});

test.describe("Uncut lane", () => {
  test("the uncut lane has its own column with 1 band and 2+ bands, and the choice is saved", async ({ page }) => {
    await open(page, "#/phage/p08/digest/xp08");
    await page.waitForSelector("table.results");
    const th = page.locator("table.results thead th.un");
    await expect(th).toHaveCount(1);
    await expect(th).toContainText("lane 2");
    await expect(th).toContainText("Uncut");
    const cell = page.locator("table.results tbody tr").first().locator("td.un");
    expect(await cell.locator("button").allInnerTexts()).toEqual(["1 band", "2+ bands", "None"]);
    await expect(page.locator("table.results tbody tr").nth(1).locator("td.un")).toHaveText("1 band expected");
    await expect(page.locator("table.results tr.cmp td.un")).toHaveText("not set");
    // it sits where the lane is on the gel: before the first enzyme
    const order = await page.evaluate(() => [...document.querySelectorAll("table.results thead th")].slice(1).map((h) => h.classList.contains("un")));
    expect(order[0]).toBe(true); expect(order.slice(1).every((x) => !x)).toBe(true);
    await cell.locator("button", { hasText: "2+ bands" }).click();
    await expect(page.locator("table.results tr.cmp td.un")).toHaveText("flagged for review");
    await expect(page.locator(".note.warn", { hasText: "more than one band" })).toHaveCount(1);
    // 2+ bands flags the digest; the reason is the reviewer's, behind a button
    await expect(page.locator(".unflag")).toContainText("flagged for the lab to review");
    await expect(page.locator(".unflag button")).toHaveCount(0);
    await expect(page.locator(".unwhy .whyrow")).toContainText("Reviewer");            // the reviewer's row sits under the warning
    expect(await page.locator(".unwhy button.why").allInnerTexts()).toEqual(["Two phages", "Nicked DNA", "Digested", "Other", "Not sure"]);
    await page.locator(".unwhy button.why", { hasText: "Nicked DNA" }).click();
    await expect(page.locator(".unwhy button.why.on")).toHaveText("Nicked DNA");
    await page.fill(".unwhy input.whynote", "two bands, about 30 and 20 kb");
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").uncut_lane_bands`)).toBe("multiple");
    const saved = () => db(page, `(() => { const e = D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08"); return [e.uncut_lane_reason, e.uncut_lane_note]; })()`);
    expect(await saved()).toEqual(["nicked", "two bands, about 30 and 20 kb"]);
    await page.evaluate(() => { location.hash = "#/"; });                    // leave and come back: the choice is read from the database
    await page.waitForSelector("table.list tbody tr");
    await page.evaluate(() => { location.hash = "#/phage/p08/digest/xp08"; });
    await page.waitForSelector("table.results");
    await expect(page.locator("table.results tbody tr").first().locator("td.un button.on")).toHaveText("2+ bands");
    await expect(page.locator(".unwhy button.why.on")).toHaveText("Nicked DNA");
    await expect(page.locator(".unwhy input.whynote")).toHaveValue("two bands, about 30 and 20 kb");
    await page.locator("table.results tbody tr").first().locator("td.un button", { hasText: "1 band" }).click();
    await expect(page.locator("table.results tr.cmp td.un")).toHaveText("intact");
    await expect(page.locator(".note.warn", { hasText: "more than one band" })).toHaveCount(0);
    await page.locator("table.results tbody tr").first().locator("td.un button", { hasText: "1 band" }).click();     // a second click clears it
    await expect(page.locator("table.results tr.cmp td.un")).toHaveText("not set");
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08").uncut_lane_bands`)).toBe(null);
    expect(await saved()).toEqual([null, null]);          // the reason only applies to 2+ bands
    // a gel with no uncut control: None takes the lane out, and that is saved
    await page.locator("table.results td.un button", { hasText: "None" }).click();
    await expect(page.locator("table.results th.un")).toHaveCount(1);        // the column stays, so the choice can be changed back
    await expect(page.locator("table.results th.un .ln")).toHaveText("no lane");
    await expect(page.locator("table.results td.un button.on")).toHaveText("None");
    await expect(page.locator('details[data-sec="enz"] > summary')).not.toContainText("Uncut");
    await page.click('[data-act="save"]');
    await expect(page.locator(".savebar .msg")).toContainText("Saved");
    expect(await db(page, `(() => { const e = D.restriction_digest_experiments.find((e) => e.restriction_digest_experiment_id === "xp08"); return [e.uncut_lane_bands, e.lane_layout.includes("U")]; })()`)).toEqual(["none", false]);
    await page.locator("table.results td.un button", { hasText: "1 band" }).click();   // a mistake: the gel has one, so it goes back where it was
    await expect(page.locator("table.results td.un button.on")).toHaveText("1 band");
    await expect(page.locator("table.results th.un .ln")).toHaveText(/^lane \d+$/);
    await expect(page.locator('details[data-sec="enz"] > summary')).toContainText("Uncut");
  });

  test("the Data quality tab counts what the uncut lanes show", async ({ page }) => {
    await open(page, "#/");
    await page.addInitScript(() => { const e = window.__DB__.restriction_digest_experiments; e[0].uncut_lane_bands = "one"; e[1].uncut_lane_bands = "one"; e[2].uncut_lane_bands = "multiple"; e[2].uncut_lane_reason = "two_phages"; e[3].uncut_lane_bands = "none"; e[4].uncut_lane_bands = "multiple"; });
    await page.reload();
    await page.evaluate(() => { location.hash = "#/quality"; });
    const row = page.locator('details[data-sec="q2"] .qrow', { hasText: "Uncut lane" });
    await expect(row).toContainText("1 band 2 ");
    await expect(row).toContainText("2+ bands 2 ");
    await expect(row).toContainText("Not recorded 6 ");
    await expect(row).toContainText("No uncut lane 1 ");
    await expect(page.locator('details[data-sec="q2"] .qrow', { hasText: "Why 2+ bands" })).toContainText("Two phages 1 ");
    await expect(page.locator('details[data-sec="q2"] .unrev')).toContainText("Uncut lane to review (1)");
    await expect(page.locator('details[data-sec="q2"] .unrev a')).toHaveCount(1);
  });
});

