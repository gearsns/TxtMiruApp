// manual/manual.md を manual.html にして、アプリと同じ場所（GitHub Pages）に置く
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { marked } from "marked";
import type { Plugin } from "vite";

const images = () => readdirSync(resolve("manual/images")).filter((name) => name.endsWith(".png"));
const image = (name: string) => readFileSync(resolve("manual/images", name));

/** 見出し（##）ごとに section に分ける。最初の見出しより前は「はじめに」にする */
const toHtml = () => {
  const sections = readFileSync(resolve("manual/manual.md"), "utf8")
    .replace(/^# .*$/m, "## はじめに")
    .split(/^(?=## )/m)
    .filter((part) => part.trim())
    .map((part) => `<section>${marked.parse(part, { async: false })}</section>`)
    .join("")
    .replaceAll('src="images/', 'src="manual_images/');
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><title>操作マニュアル</title></head><body>${sections}</body></html>`;
};

export const manual = (): Plugin => ({
  name: "manual",
  // 開発サーバーでは、その場で作って返す
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? "").split("?")[0];
      const name = images().find((n) => path === `/manual_images/${n}`);
      if (path === "/manual.html") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(toHtml());
      } else if (name) {
        res.setHeader("Content-Type", "image/png");
        res.end(image(name));
      } else {
        next();
      }
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "manual.html", source: toHtml() });
    for (const name of images()) {
      this.emitFile({ type: "asset", fileName: `manual_images/${name}`, source: image(name) });
    }
  },
});
