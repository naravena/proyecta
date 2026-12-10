import { readFile, writeFile } from "node:fs/promises";
const source = new URL("../apps/shared-web/collaboration.js", import.meta.url);
const content = await readFile(source, "utf8");
for (const app of ["desktop", "ensayo"]) {
  const target = new URL(
    `../apps/${app}/web/collaboration.js`,
    import.meta.url,
  );
  if (process.argv.includes("--check")) {
    if ((await readFile(target, "utf8")) !== content)
      throw new Error(
        `${app}: shared client asset is stale; run bun tools/sync-client-assets.mjs`,
      );
  } else await writeFile(target, content);
}
