// One-off cleanup: remove orphaned / upstream locale entries from all locale files.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "locales");

const removePaths = [
  "AboutSettingsPage.legalInfo.settings.userAgreement",
  "ExtensionSettingsPage.top",
  "HelpSettingsPage.top",
  "HelpSettingsPage.community",
  "IntelligenceSettingsPage.mcpServer.settings.docs",
  "GameErrorPage.helpUrl",
  "StarUsModal",
];

const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

for (const file of files) {
  const p = join(dir, file);
  const data = JSON.parse(readFileSync(p, "utf8"));
  let changed = false;
  for (const path of removePaths) {
    const keys = path.split(".");
    let obj = data;
    for (let i = 0; i < keys.length - 1; i++) {
      obj = obj?.[keys[i]];
      if (!obj) break;
    }
    const last = keys[keys.length - 1];
    if (obj && Object.prototype.hasOwnProperty.call(obj, last)) {
      delete obj[last];
      changed = true;
    }
  }
  if (changed) {
    writeFileSync(p, JSON.stringify(data, null, 2) + "\n", "utf8");
    console.log("cleaned:", file);
  } else {
    console.log("no change:", file);
  }
}
