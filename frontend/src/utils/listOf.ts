/** Items as a sentence lists them: "EN", "EN and FR", "EN, FR, and PT-BR". */
export function listOf(items: readonly string[]): string {
  if (items.length <= 2) {
    return items.join(' and ');
  }
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}
