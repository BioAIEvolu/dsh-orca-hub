export declare function buildActionKeys(srcDir?: string): {
  table: Map<string, readonly string[]>
  excluded: { action: string; key: string; reason: string }[]
  order: string[]
}
export declare function renderActionKeys(input: { table: Map<string, readonly string[]>; excluded: { action: string; key: string; reason: string }[] }): string
