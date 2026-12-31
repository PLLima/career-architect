/** The first letters of a name, instead of a logo that would have to be downloaded. */
export const initialsOf = (name: string): string =>
  (name.match(/[\p{L}\p{N}]+/gu) ?? [])
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
