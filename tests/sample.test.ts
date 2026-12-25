import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appendCsv, readCsvFile } from "../src/lib/csv";
import { importPrices } from "../src/lib/importer";
import { freshnessReport } from "../src/lib/reports";
import { generateSample, refreshSample } from "../src/lib/sample";
import { getContext, readCatalog, USER_PRICES_FILE } from "../src/lib/store";
import { FILES } from "../src/lib/validate";
import { NOW, tmpConfig } from "./helpers";

const later = (days: number, ms = 0) => new Date(NOW.getTime() + days * 86_400_000 + ms);

function sample() {
  const { cfg } = tmpConfig();
  generateSample(cfg.dataDir, NOW, cfg.currency);
  return { cfg, prices: path.join(cfg.dataDir, FILES.prices.file) };
}

const all = (dir: string) => Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));

describe("sample refresh", () => {
  it("brings stale sample prices back to fresh", () => {
    const { cfg } = sample();
    const day = later(30);
    expect(freshnessReport(readCatalog(cfg, day), cfg, day).fresh).toBe(0);
    expect(refreshSample(cfg, cfg.dataDir, day).status).toBe("refreshed");
    const r = freshnessReport(readCatalog(cfg, day), cfg, day);
    expect(r.fresh + r.nearLimit).toBeGreaterThan(r.total * 0.9);
  });

  it("runs once a day, even when the timer fires a bit under 24 hours later", () => {
    const { cfg } = sample();
    expect(refreshSample(cfg, cfg.dataDir, NOW).status).toBe("current");
    expect(refreshSample(cfg, cfg.dataDir, later(1, -5000)).status).toBe("refreshed");
    expect(refreshSample(cfg, cfg.dataDir, later(1)).status).toBe("current");
  });

  it("does nothing when the app uses another data folder", () => {
    const { cfg, prices } = sample();
    const before = fs.readFileSync(prices, "utf8");
    expect(refreshSample(cfg, path.join(cfg.dataDir, "../sample"), later(30)).status).toBe("not-sample-folder");
    expect(fs.readFileSync(prices, "utf8")).toBe(before);
  });

  it("leaves the folder alone when a real price was imported into it", () => {
    const { cfg, prices } = sample();
    const row = { ...readCsvFile(prices)[0], seen_on: "2026-11-01", source: "receipt" };
    importPrices(cfg, [row], { acceptFlagged: true, now: NOW });
    const before = all(cfg.dataDir);
    expect(before[FILES.prices.file]).toContain("receipt");
    expect(refreshSample(cfg, cfg.dataDir, later(30)).status).toBe("has-other-prices");
    expect(all(cfg.dataDir)).toEqual(before);
  });

  it("only replaces the prices, not the catalog or what users sent", () => {
    const { cfg } = sample();
    appendCsv(path.join(cfg.dataDir, FILES.shops.file), [...FILES.shops.headers], [["x1", "Real Shop", "Real", "Street 1", 10, -30, "sample-town", true]]);
    const userFile = path.join(cfg.runtimeDir, USER_PRICES_FILE);
    appendCsv(userFile, [...FILES.prices.headers], [["p0001", "s01", 99, "EUR", false, "", "2026-11-01", "user"]]);
    const before = all(cfg.dataDir);
    const user = fs.readFileSync(userFile, "utf8");
    expect(refreshSample(cfg, cfg.dataDir, later(30)).status).toBe("refreshed");
    const after = all(cfg.dataDir);
    expect(Object.keys(after).filter((f) => after[f] !== before[f])).toEqual([FILES.prices.file]);
    // No temporary files left behind.
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(fs.readFileSync(userFile, "utf8")).toBe(user);
  });

  it("swaps the file in whole, so a reader that has it open keeps the old one", () => {
    const { cfg, prices } = sample();
    const before = fs.readFileSync(prices, "utf8");
    const fd = fs.openSync(prices, "r");
    refreshSample(cfg, cfg.dataDir, later(30));
    expect(fs.readFileSync(fd, "utf8")).toBe(before);
    fs.closeSync(fd);
    expect(fs.readFileSync(prices, "utf8")).not.toBe(before);
  });

  it("is picked up by a running app without a restart", () => {
    const { cfg } = tmpConfig();
    const newest = () => getContext(cfg).catalog.prices.map((p) => p.seenOn).sort().at(-1);
    const now = new Date();
    generateSample(cfg.dataDir, new Date(now.getTime() - 30 * 86_400_000), cfg.currency);
    const old = newest();
    refreshSample(cfg, cfg.dataDir, now);
    expect(old).toBeDefined();
    expect(newest()! > old!).toBe(true);
  });
});
