import { normalize } from "../utils/text";

export const EMBEDDING_SIZE = 512;

const STOP_WORDS = new Set(
  ("le la les un une des de du et ou a au aux en dans pour par sur avec ce cette est sont je nous vous il " +
    "mon ma mes votre vos pas ne que qui comment quoi the a an and or of to in on for is are i we you my it how what")
    .split(" "),
);

export function embed(text: string): number[] {
  const vector = new Array(EMBEDDING_SIZE).fill(0);
  const words = normalize(text).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w));

  for (const word of words) {

    vector[hash(word.slice(0, 6)) % EMBEDDING_SIZE] += 1;
  }

  const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0)) || 1;
  return vector.map((x) => x / length);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function hash(word: string): number {
  let h = 0;
  for (const char of word) h = (h * 31 + char.charCodeAt(0)) >>> 0;
  return h;
}
