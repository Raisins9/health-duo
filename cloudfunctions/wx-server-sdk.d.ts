declare module 'wx-server-sdk' {
  interface WxContext {
    OPENID?: string;
    APPID?: string;
    UNIONID?: string;
  }
  interface DbCollection {
    where(query: Record<string, unknown>): DbQuery;
    doc(id: string): DbDoc;
    add(params: { data: Record<string, unknown> }): Promise<{ _id: string }>;
  }
  interface DbQuery {
    limit(n: number): DbQuery;
    orderBy(field: string, order: 'asc' | 'desc'): DbQuery;
    get(): Promise<{ data: Array<Record<string, any>> }>;
    update(params: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
    remove(): Promise<{ stats: { removed: number } }>;
  }
  interface DbDoc {
    update(params: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
    remove(): Promise<{ stats: { removed: number } }>;
  }
  interface Database {
    collection(name: string): DbCollection;
    command: {
      inc(n: number): unknown;
      addToSet(val: unknown): unknown;
    };
    runTransaction<T>(fn: (tx: Database) => Promise<T>): Promise<T>;
  }
  const cloud: {
    DYNAMIC_CURRENT_ENV: symbol;
    init(config?: { env?: string }): void;
    getWXContext(): WxContext;
    database(): Database;
    deleteFile(params: { fileList: string[] }): Promise<unknown>;
  };
  export default cloud;
}
