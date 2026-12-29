import { describe, it, expect, vi } from 'vitest';
import { getUpdateTargets, makeTBody } from './logic';

vi.mock('../../plugins', () => ({ TxtMiruSiteManager: { FindSite: () => null } }));

describe('フォルダ表示', () => {
    const list = () => [
        { id: 1, name: 'A', url: 'a', folder: '完結', cur_page: 1, max_page: 1 },
        { id: 2, name: 'B', url: 'b', folder: '', cur_page: 1, max_page: 3 },
    ];
    const render = (open?: string) => {
        const div = document.createElement('div');
        div.innerHTML = makeTBody(list(), 'list_no', 'list_no', open);
        return div;
    };
    it('開いたフォルダ以外の行は非表示で残る', () => {
        const div = render('');
        expect(div.querySelectorAll('.grid_folder')).toHaveLength(2);
        expect(div.querySelectorAll('.grid_row[url]')).toHaveLength(2);
        expect(div.querySelector('.closed')?.getAttribute('url')).toBe('a');
        expect(div.textContent).toContain('新着 1');
    });
    it('全部閉じられる', () => {
        expect(render(' ').querySelectorAll('.closed')).toHaveLength(2);
    });
});

describe('更新確認の対象', () => {
    it('閉じたフォルダの作品は調べない', () => {
        const div = document.createElement('div');
        div.innerHTML = '<div class="grid_row closed" url="a"></div><div class="grid_row" url="b"></div>';
        expect(getUpdateTargets(div.querySelectorAll('.grid_row')).map(i => i.url)).toEqual(['b']);
    });
});
