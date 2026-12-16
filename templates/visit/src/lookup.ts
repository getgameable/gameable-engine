/**
 * The lookup's answer: the one the page's first script asked (index.html), once; else asked here.
 *
 * @param address The lookup's address.
 * @returns Its answer.
 */
export async function lookupAnswer(address: string): Promise<Response> {
  const first = (globalThis as { __visitLookup?: { url: string; answer: Promise<Response> } })
    .__visitLookup;
  if (first !== undefined && first.url === address) {
    delete (globalThis as { __visitLookup?: unknown }).__visitLookup;
    const answer = await first.answer.catch(() => null);
    if (answer?.ok) return answer;
  }
  return fetch(address, { credentials: 'same-origin' });
}
