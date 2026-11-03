// Deep merge of the app's locale tree over the package's shared one.
//
// A shallow spread would replace a whole group, so the shared keys inside a
// group the app also defines would be lost; the app's value wins on a leaf
// conflict. The type-level twin below mirrors the runtime merge: a group both
// dictionaries define carries both key sets. An intersection type cannot
// express this — a key only one side defines would read as `never` and vanish
// from the key union.

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export type MergedDictionaries<TShared, TOwn> = {
  [K in keyof TShared | keyof TOwn]: K extends keyof TOwn
    ? TOwn[K] extends Record<string, unknown>
      ? K extends keyof TShared
        ? TShared[K] extends Record<string, unknown>
          ? MergedDictionaries<TShared[K], TOwn[K]>
          : TOwn[K]
        : TOwn[K]
      : TOwn[K]
    : K extends keyof TShared
      ? TShared[K]
      : never
}

export function mergeDictionary<TShared extends Record<string, unknown>, TOwn extends Record<string, unknown>>(
  shared: TShared,
  own: TOwn,
): MergedDictionaries<TShared, TOwn> {
  const merged: Record<string, unknown> = { ...shared }
  for (const [key, value] of Object.entries(own)) {
    const base = merged[key]
    merged[key] = isPlainObject(base) && isPlainObject(value) ? mergeDictionary(base, value) : value
  }
  return merged as MergedDictionaries<TShared, TOwn>
}
