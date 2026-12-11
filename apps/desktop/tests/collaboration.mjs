import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const temporary = await mkdtemp(resolve(tmpdir(), "proyecta-shared-ui-"));
const child = spawn(
  resolve(
    "target/debug/examples/collaboration_bridge" +
      (process.platform === "win32" ? ".exe" : ""),
  ),
  [temporary],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const pending = [];
createInterface({ input: child.stdout }).on("line", (line) => {
  const job = pending.shift();
  const result = JSON.parse(line);
  if (result.error) job.reject(new Error(result.error));
  else job.resolve(result.result);
});
const native = (_, args) =>
  new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
    child.stdin.write(JSON.stringify(args.request) + "\n");
  });
const server = createServer(async (req, res) => {
  if (req.url === "/") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(
      '<html lang="es"><body><script type="module">import {openCollaboration} from "/collaboration.js"; window.openShared=()=>openCollaboration(window.native,()=>{});</script></body></html>',
    );
    return;
  }
  if (req.url !== "/collaboration.js") {
    res.writeHead(404).end();
    return;
  }
  res.setHeader("content-type", "text/javascript; charset=utf-8");
  res.end(await readFile(new URL("../web/collaboration.js", import.meta.url)));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true });
try {
  const firstRun = await browser.newPage();
  const requests = [];
  await firstRun.exposeFunction("native", (_, { request }) => {
    requests.push(request);
    return { unlocked: true, profiles: [], active: null };
  });
  await firstRun.goto(`http://127.0.0.1:${server.address().port}/`);
  await firstRun.waitForFunction(() => window.openShared);
  await firstRun.evaluate(() => window.openShared());
  await firstRun.getByText("No hay iglesias vinculadas.", { exact: false }).waitFor();
  assert.equal(await firstRun.getByRole("button", { name: "Abrir perfil y banda" }).count(), 0);
  assert.equal(await firstRun.getByRole("button", { name: "Actualizar bandas" }).count(), 0);
  await firstRun.getByLabel("Código de invitación o dispositivo").fill(
    `https://api.invalid/v1#${"a".repeat(64)}`,
  );
  await firstRun.getByLabel("Nombre visible", { exact: true }).fill("Synthetic");
  await firstRun.getByRole("button", { name: "Vincular", exact: true }).click();
  assert.deepEqual(requests.find((r) => r.action === "link"), {
    action: "link", base: "https://api.invalid/v1", token: "a".repeat(64),
    name: "Synthetic", label: "Proyecta",
  });
  await firstRun.close();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  await page.exposeFunction("native", native);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.openShared);
  await page.evaluate(() => window.openShared());
  await page
    .getByLabel("Clave local", { exact: true })
    .fill("synthetic local phrase");
  await page
    .getByRole("button", { name: "Desbloquear / crear almacén" })
    .click();
  assert.equal(
    await page.getByLabel("Perfil", { exact: true }).locator("option:checked").textContent(),
    "Synthetic · Iglesia Sintética",
  );
  await page
    .getByLabel("Banda", { exact: true })
    .selectOption({ label: "Synthetic band" });
  await page.getByRole("button", { name: "Abrir perfil y banda" }).click();
  await page.getByRole("button", { name: "Leer / tonalidad personal" }).click();
  await page
    .getByLabel("Tono personal, no modifica el tono global")
    .selectOption("2");
  await page.waitForFunction(() =>
    [...document.querySelectorAll("pre")].some((p) =>
      p.textContent.includes("[D]Texto"),
    ),
  );
  await page.getByRole("button", { name: "Guardar solo mi tono" }).click();
  assert.equal(
    (await native("", { request: { action: "status" } })).active.pending.length,
    0,
  );
  await page
    .getByRole("button", { name: "Nueva propuesta", exact: true })
    .click();
  await page
    .getByLabel("Título", { exact: true })
    .fill("<img src=x onerror=alert(1)>");
  await page.getByLabel("Letra y acordes ChordPro").fill("[C]Texto");
  await page
    .getByRole("button", { name: "Guardar borrador sin enviar" })
    .click();
  await page
    .getByRole("button", { name: "Enviar propuesta", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirmar interpretación real", exact: true })
    .click();
  await page
    .getByLabel("Synthetic · instrumento/parte (vacío para no participar)")
    .fill("Voz");
  await page
    .getByRole("button", { name: "Confirmar explícitamente", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Nueva propuesta", exact: true })
    .waitFor();
  const status = await native("", { request: { action: "status" } });
  assert.equal(status.active.pending[0].action, "song.propose");
  assert.equal(
    status.active.pending[0].document.song.title,
    "<img src=x onerror=alert(1)>",
  );
  // Publications/confirmations are exclusive batches: the next interpretation
  // remains durable but is not mixed into the song proposal request.
  const drafts = await native("", { request: { action: "drafts", after: "" } });
  assert(drafts.some((d) => d.draft.participants?.[0]?.part === "Voz"));
  assert.equal(await page.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole("button", { name: "Bloquear perfiles" }).click();
  console.log(
    "Shared UI + real Rust/SQLite: unlock, personal key without global queue, scoped draft/proposal, interpretation participants, safe DOM, no localStorage, phone/tablet PASS",
  );
} finally {
  await browser.close();
  const closed = once(child, "close");
  child.stdin.end();
  await closed;
  await new Promise((r) => server.close(r));
  assert(resolve(temporary).startsWith(resolve(tmpdir()) + requireSeparator()));
  await rm(temporary, { recursive: true, force: true });
}
function requireSeparator() {
  return process.platform === "win32" ? "\\" : "/";
}
