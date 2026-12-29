const splitExtracted = (text: string): string[] => {
    const result: string[] = [];
    let lastIndex = 0;
    let i = 0;

    const pairs: Record<string, string> = {
        '[[': ']]',
        '[': ']'
    };

    while (i < text.length) {
        // pixivの [[rb:〜>〜]] などのタグ検出用
        if (text.startsWith('[[', i)) {
            const j = text.indexOf(']]', i);
            if (j !== -1) {
                if (lastIndex !== i) result.push(text.slice(lastIndex, i));
                result.push(text.slice(i, j + 2));
                lastIndex = i = j + 2;
                continue;
            }
        } else if (text.startsWith('[', i)) {
            const j = text.indexOf(']', i);
            if (j !== -1) {
                if (lastIndex !== i) result.push(text.slice(lastIndex, i));
                result.push(text.slice(i, j + 1));
                lastIndex = i = j + 1;
                continue;
            }
        }
        i++;
    }

    if (lastIndex < text.length) result.push(text.slice(lastIndex));
    return result;
};

const totext = (html: string) => html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type ItemType = "text" | "ruby" | "tag" | "break";
interface LineItemNode {
    type: ItemType;
    text: string;
    rubyText?: string;
}
type LineItem = LineItemNode[];

const build = (lineItem: LineItem) => {
    const htmlArr = [];
    for (const item of lineItem) {
        if (item.type === "text") {
            htmlArr.push(totext(item.text));
        } else if (item.type === "ruby") {
            htmlArr.push(`<ruby>${totext(item.text)}<rt>${totext(item.rubyText || "")}</rt></ruby>`);
        } else if (item.type === "tag") {
            htmlArr.push(item.text);
        } else if (item.type === "break") {
            htmlArr.push("<br>");
        }
    }
    return htmlArr.join("");
};

// pixivルビ記法: [[rb:漢字 > ルビ]] または [rb:漢字=ルビ]
const RE_PIXIV_RUBY_1 = /^\[\[rb:(.*?)[>＞](.*?)\]\]$/;
const RE_PIXIV_RUBY_2 = /^\[rb:(.*?)[=＝](.*?)\]$/;
// pixivの改ページ記法: [newpage]
const RE_PIXIV_NEWPAGE = /^\[newpage\]$/i;
// pixivの縦中横・注釈などのタグを必要に応じて調整
const RE_PIXIV_TAG = /^\[([a-zA-Z0-9_-]+)(?:\s+(.*?))?\]$/;

export const parsePixiv = (src: string): LineItem[] => {
    const ret: LineItem[] = [];
    for (const line of src.split(/\n/)) {
        const lineItem: LineItem = [];

        // 行ごとの簡易分割（タグやルビ単位に分解）
        const parts = splitExtracted(line);
        if (parts.length === 0 && line.length > 0) {
            parts.push(line);
        }

        for (const target of parts) {
            let r: RegExpMatchArray | null;

            // 1. [[rb:漢字 > ルビ]] の形式
            if (r = target.match(RE_PIXIV_RUBY_1)) {
                const [, base, ruby] = r;
                lineItem.push({ type: "ruby", text: base.trim(), rubyText: ruby.trim() });
            }
            // 2. [rb:漢字=ルビ] の形式
            else if (r = target.match(RE_PIXIV_RUBY_2)) {
                const [, base, ruby] = r;
                lineItem.push({ type: "ruby", text: base.trim(), rubyText: ruby.trim() });
            }
            // 3. [newpage] などの改ページ・特殊タグ
            else if (target.match(RE_PIXIV_NEWPAGE)) {
                lineItem.push({ type: "tag", text: '<hr class="pagesplit">' });
            }
            // 4. その他のタグや通常のテキスト
            else {
                // 通常テキストの中にタグが含まれない場合のフォールバック
                if (target.startsWith('[') && target.endsWith(']')) {
                    // その他のpixiv独自タグ（必要に応じて調整）
                    lineItem.push({ type: "tag", text: `<!-- ${target} -->` });
                } else {
                    lineItem.push({ type: "text", text: target });
                }
            }
        }
        ret.push(lineItem);
    }
    return ret;
};

export const pixiv2html = (src: string) => parsePixiv(src)
    .map(lineItem => `<p>${build(lineItem)}</p>`)
    .join("");
