/**
 * Run every deterministic suite in one go and print a single summary.
 *
 * Each suite seeds the data it needs and drives a real Chrome, so nothing here
 * depends on which videos YouTube happens to show today.
 *
 * Usage: node run-all.mjs
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const SUITES = [
  ["tag-flow-test.mjs", "tag a channel from a card, chip and watch button agree"],
  ["popover-close-test.mjs", "the picker closes after choosing"],
  ["channel-tag-test.mjs", "channel pages can be tagged from any tab"],
  ["id-upgrade-test.mjs", "a handle-tagged channel becomes a UC-keyed entry"],
  ["dedupe-test.mjs", "one channel stored twice collapses into one"],
  ["untag-sync-test.mjs", "an untag survives a stale record from the other machine"],
  ["filters-test.mjs", "popup wiring, watched/members filters, section hiding"],
  ["shorts-filter-test.mjs", "the Shorts filter hides and restores the shelf"],
  ["chat-filter-test.mjs", "live chat is hidden, and fullscreen has no gap"],
  ["all-channels-test.mjs", "All channels always lands on, or refreshes, the feed"],
  ["category-loop-test.mjs", "opening a category never reload-loops"],
  ["header-test.mjs", "the category header keeps Play all, the sort toggle and Refresh"],
  ["rename-test.mjs", "a category can be renamed inline"],
  ["days-test.mjs", "the popup day window drives the category view"],
  ["channel-playall-test.mjs", "the channel Videos tab plays what is shown"],
  ["upcoming-test.mjs", "premieres parse their date and are flagged upcoming"],
  ["queue-test.mjs", "a finished video advances the queue in place"],
  ["stop-test.mjs", "Stop clears the queue and returns to Subscriptions"],
  ["narrow-test.mjs", "the sidebar stays in the guide and the panel on screen"],
];

const only = process.argv.slice(2);
const chosen = only.length
  ? SUITES.filter(([file]) => only.some((name) => file.includes(name)))
  : SUITES;

const present = new Set(readdirSync(".").map((f) => f.toLowerCase()));
const results = [];

for (const [file, label] of chosen) {
  if (!present.has(file.toLowerCase())) {
    results.push({ file, label, status: "missing" });
    continue;
  }
  process.stdout.write(`\n=== ${label} (${file})\n`);
  const run = spawnSync(process.execPath, [file], { encoding: "utf8", timeout: 420000 });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  const fails = output
    .split("\n")
    .filter((line) => /^FAIL/.test(line.trim()))
    .map((line) => line.trim());

  const status = run.status === 0 && fails.length === 0 ? "pass" : "fail";
  results.push({ file, label, status, fails });
  for (const line of output.split("\n")) {
    if (/^(PASS|FAIL)/.test(line.trim())) console.log(line.trim());
  }
  if (run.error) console.log("error:", run.error.message);
}

console.log("\n──────── summary ────────");
for (const r of results) {
  console.log(`${r.status === "pass" ? "PASS" : r.status === "missing" ? "SKIP" : "FAIL"}  ${r.file}  —  ${r.label}`);
  if (r.fails) for (const line of r.fails) console.log(`       ${line}`);
}
const failed = results.filter((r) => r.status === "fail").length;
console.log(
  `\n${results.length - failed} of ${results.length} suites passing` +
    (failed ? `, ${failed} failing` : "")
);
process.exit(failed ? 1 : 0);
