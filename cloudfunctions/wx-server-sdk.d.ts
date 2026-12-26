declare module 'wx-server-sdk' {
  interface WxContext {
    OPENID?: string;
    APPID?: string;
    UNIONID?: string;
  }

  interface DbQuery {
    limit(n: number): DbQuery;
    skip(n: number): DbQuery;
    orderBy(field: string, order: 'asc' | 'desc'): DbQuery;
    get(): Promise<{ data: Array<Record<string, any>> }>;
    update(params: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
    remove(): Promise<{ stats: { removed: number } }>;
    count(): Promise<{ total: number }>;
  }

  interface DbDoc {
    get(): Promise<{ data: Record<string, any> }>;
    set(params: { data: Record<string, unknown> }): Promise<{ _id?: string; stats?: { updated?: number; created?: number } }>;
    update(params: { data: Record<string, unknown> }): Promise<{ stats: { updated: number } }>;
    remove(): Promise<{ stats: { removed: number } }>;
  }

  interface DbCollection {
    where(query: Record<string, unknown>): DbQuery;
    doc(id: string): DbDoc;
    add(params: { data: Record<string, unknown> }): Promise<{ _id: string }>;
  }

  /**
   * Real CloudBase TransactionCollection ONLY supports doc(id) and add({ data }).
   * .where() is NOT supported inside db.runTransaction() in wx-server-sdk.
   */
  interface TransactionCollection {
    doc(id: string): DbDoc;
    add(params: { data: Record<string, unknown> }): Promise<{ _id: string }>;
  }

  interface Transaction {
    collection(name: string): TransactionCollection;
    rollback(reason?: unknown): Promise<never>;
  }

  interface DatabaseCommand {
    inc(n: number): unknown;
    addToSet(val: unknown): unknown;
    gte(val: unknown): unknown;
    lte(val: unknown): unknown;
    gt(val: unknown): unknown;
    lt(val: unknown): unknown;
    in(vals: unknown[]): unknown;
    neq(val: unknown): unknown;
    and(...exprs: unknown[]): unknown;
  }

  interface Database {
    collection(name: string): DbCollection;
    command: DatabaseCommand;
    runTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  }

  interface MsgSecCheckResponse {
    errCode?: number;
    errMsg?: string;
    result?: {
      suggest?: 'risky' | 'pass' | 'review';
      label?: number;
    };
  }

  const cloud: {
    DYNAMIC_CURRENT_ENV: symbol;
    init(config?: { env?: string }): void;
    getWXContext(): WxContext;
    database(): Database;
    downloadFile(params: { fileID: string }): Promise<{ fileContent: Buffer; statusCode?: number }>;
    deleteFile(params: { fileList: string[] }): Promise<{ fileList?: Array<{ fileID: string; status: number; errMsg: string }> }>;
    openapi: {
      security: {
        msgSecCheck(params: {
          openid: string;
          scene: 1 | 2 | 3 | 4;
          version: 2;
          content: string;
        }): Promise<MsgSecCheckResponse>;
      };
    };
  };
  export default cloud;
}
