import * as Shared from '@shared'
import { TxtMiruSitePlugin } from '../base'
import { TxtMiruLib } from '../shared/TxtMiruLib'
const { KumihanMod } = TxtMiruLib;

export const MANUAL_URL = "txtmiru://manual";
const TITLE = "操作マニュアル";

/**
 * 同じ場所に置いた manual.html を、小説と同じ形（目次と各話）で表示する
 * txtmiru://manual が目次、txtmiru://manual/1 が1話目
 */
export class TxtMiruManualSite extends TxtMiruSitePlugin {
    Match = (url: string) => url === MANUAL_URL || url.startsWith(`${MANUAL_URL}/`);

    GetDocument = async (txtMiru: TxtMiruDocParam, url: string): Promise<TxtMiruItem> => {
        const res = await fetch(new URL("manual.html", location.href), txtMiru.signal ? { signal: txtMiru.signal } : {});
        if (!res.ok) throw new Error(`manual.html: ${res.status}`);
        const source = new DOMParser().parseFromString(await res.text(), "text/html");
        const sections = Array.from(source.querySelectorAll("section"));
        const titles = sections.map(s => s.querySelector("h2")?.textContent ?? "");
        const no = Number(url.slice(MANUAL_URL.length + 1)) || 0;
        const section = sections[no - 1];

        const link = (i: number) => `${MANUAL_URL}/${i + 1}`;
        const html = section
            ? section.innerHTML
            : `<h1 class="novel_title">${TITLE}</h1>` + titles.map((title, i) =>
                `<div class="novel_sublist"><a href="${link(i)}">${Shared.escapeHtml(title)}</a></div>`
            ).join("");
        const doc = new DOMParser().parseFromString(`<div class="TxtMiruTop">${html}</div>`, "text/html");
        // 画像は画面に収まる大きさにする
        doc.querySelectorAll("img").forEach(img => img.setAttribute("style", "max-width:80vw;max-height:70vh"));
        KumihanMod("", doc);

        const item: TxtMiruItem = {
            className: "contents",
            url,
            title: section ? `${titles[no - 1]} - ${TITLE}` : TITLE,
            html: doc.body.innerHTML,
            "episode-index": section ? MANUAL_URL : "./index.html",
            "episode-index-text": section ? TITLE : import.meta.env.APP_FULL_TITLE,
        };
        if (no > 1 && section) item["prev-episode"] = link(no - 2);
        if (no < sections.length) item["next-episode"] = link(section ? no : 0);
        return item;
    };

    Name = () => "TxtMiruManual";
}
