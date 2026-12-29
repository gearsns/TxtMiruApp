export interface SettingField {
    id: string
    value: string | number | boolean
};

export interface FavoriteField {
    id?: number
    name: string
    author?: string | undefined
    url: string
    cur_url?: string | undefined
    cur_page?: number | undefined
    max_page?: number | undefined
    folder?: string | undefined
};

export type ApiConfig = { baseUrl: string; userId: string };

export interface FavoriteCache {
    key: string
    list: FavoriteField[]
}

export type FavoriteOp = { seq?: number; key: string } & (
    | { type: "add"; item: FavoriteField }
    | { type: "update"; id: number; url: string; item: Partial<FavoriteField> }
    | { type: "delete"; id: number; url: string }
);
