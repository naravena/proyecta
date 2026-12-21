import { readFile, writeFile } from "node:fs/promises";
for (const file of ["collaboration.js", "history-model.js", "history-panel-web.js"]) {
  const source = new URL(`../apps/shared-web/${file}`, import.meta.url);
  const content = await readFile(source, "utf8");
  for (const app of ["desktop", "ensayo"]) {
    const target = new URL(`../apps/${app}/web/${file}`, import.meta.url);
    if (process.argv.includes("--check")) {
      if ((await readFile(target, "utf8")) !== content)
        throw new Error(
          `${app}/${file}: shared client asset is stale; run bun tools/sync-client-assets.mjs`,
        );
    } else await writeFile(target, content);
  }
}
