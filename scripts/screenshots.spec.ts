// マニュアル用の画像を manual/images に撮る: pnpm screenshots
import { test, type Page } from "@playwright/test";

const out = (name: string) => `manual/images/${name}.png`;

// 撮影用の架空の小説: [ファイル名, 見出し, 本文, 繰り返し回数]
const CHAPTERS: [string, string, string, number][] = [
  ['01_閉館後の灯り', '第一話　閉館後の灯り',
    '　丘の上の図書館には、閉館の鐘が鳴ったあとも、ひとつだけ灯りの消えない窓があった。\n\n' +
    '　司書見習いの｜灯里《あかり》は、返却された本を抱えたまま、その窓を見上げた。\n\n' +
    '「また、ついている」\n\n' +
    '　鍵は確かにかけたはずだった。午後九時を過ぎた館内には、誰も残っていないはずである。\n\n' +
    '　石の階段をのぼると、古い木の扉は音もなく開いた。奥の閲覧室から、紙をめくる音が聞こえてくる。\n\n' +
    '　机の上には一冊の大きな星図が広げられ、その上で銀色の光がゆっくりと回っていた。\n\n' +
    '「ようこそ。次の頁を読んでくれる人を、ずっと待っていたんだ」\n\n' +
    '　声の主の姿は見えない。けれど灯里は、不思議と怖いとは思わなかった。\n', 3],
  ['02_星図の約束', '第二話　星図の約束',
    '　星図の頁には、まだ名前のない星が十二個描かれていた。\n\n' +
    '「名前を呼ぶと、星は空に帰る」と声は言った。\n\n' +
    '　灯里は指先で最初の星をなぞった。\n', 2],
  ['03_朝を待つ', '第三話　朝を待つ',
    '　東の空が白みはじめるころ、最後の星だけが頁に残っていた。\n\n　灯里は静かに息を吸った。\n', 2],
]

// お気に入りの架空データ: [タイトル, 著者, ID, 現在ページ, 総ページ]
const FAVORITES: [string, string, string, number, number][] = [
  ['星降る図書館', '灯里文庫', 'n0000aa', 3, 12],
  ['雨の日の時計屋', '見本 太郎', 'n0000bb', 24, 24],
  ['北の港の料理人', '見本 花子', 'n0000cc', 8, 15],
]

async function open(page: Page) {
  await page.goto("index.html");
  await page.waitForTimeout(2000);
}

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: out(name) });
};

// 日本語名のフォルダは setInputFiles でタイムアウトすることがあるので、ページ内でファイルを組み立てる
async function loadSample(page: Page) {
  const files = CHAPTERS.map(([name, title, body, repeat]) => ({
    path: `星降る図書館/${name}.txt`,
    text: `${title}\n灯里文庫\n\n${body.repeat(repeat)}`,
  }));
  await page.locator("#local-file").evaluate((input, list) => {
    const data = new DataTransfer();
    for (const { path, text } of list) {
      const file = new File([text], path.split("/").pop()!);
      data.items.add(Object.assign(file, { fullpath: path }));
    }
    (input as HTMLInputElement).files = data.files;
    input.dispatchEvent(new Event("change"));
  }, files);
  await page.waitForTimeout(1500);
}

async function openChapter(page: Page, prefix: string) {
  await page.locator("#contents a").filter({ hasText: prefix }).first().click();
  await page.waitForTimeout(1500);
}

async function choose(page: Page, ...ids: string[]) {
  for (const id of ids) await page.locator(`txtmiru-config label:has(#${id})`).click();
}

const save = async (page: Page) => {
  await page.click('txtmiru-config [data-action="regist"]');
  await page.waitForTimeout(1000);
};

const addFavorites = (page: Page) => page.evaluate(async (list) => {
  const path = "/src/services/storage/index.ts";
  const { db } = await import(/* @vite-ignore */ path);
  for (const [name, author, id, cur, max] of list) {
    const url = `https://ncode.syosetu.com/${id}/`;
    await db.addFavorite(name, author, url, `${url}${cur}/`, cur, max);
  }
}, FAVORITES);

test("開始画面とメニュー", async ({ page }) => {
  await open(page);
  await shot(page, "start");
  await page.click(".menu-trigger");
  await shot(page, "menu");
});

test("小説を開いて読む", async ({ page }) => {
  await open(page);
  await page.keyboard.press("l");
  await shot(page, "url");
  await page.click('txtmiru-input-url [data-action="close"]');
  await page.keyboard.press("o");
  await shot(page, "file");
  await loadSample(page);
  await shot(page, "index");
  await openChapter(page, "01_");
  await shot(page, "read");
});

test("設定とボタン", async ({ page }) => {
  await open(page);
  await page.keyboard.press("c");
  await page.waitForTimeout(800);
  await choose(page, "show-episode-true", "show-index-true");
  await shot(page, "config");
  await save(page);
  await page.keyboard.press("o");
  await loadSample(page);
  await openChapter(page, "02_");
  await shot(page, "buttons");
  await page.keyboard.press("c");
  await page.waitForTimeout(800);
  await choose(page, "theme-type-dark", "menu-position-bottom");
  await save(page);
  await shot(page, "dark");
});

test("お気に入り", async ({ page }) => {
  await open(page);
  await addFavorites(page);
  await page.keyboard.press("f");
  await shot(page, "favorite");
  const row = page.locator(".grid_row[item_id]").first();
  await row.click({ button: "right" });
  await shot(page, "favorite-menu");
  await open(page);
  await page.keyboard.press("f");
  await row.click();
  await page.click('txtmiru-favorite [data-action="move"]');
  await shot(page, "folder-move");
  await page.locator("#folder_dialog input").fill("あとで読む");
  await page.click('#folder_dialog button[value="new"]');
  await shot(page, "folders");
});
