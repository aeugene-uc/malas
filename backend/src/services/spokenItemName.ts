import { normaliseName } from "./normaliseName.js";

type SpokenItem = {
  // What the model filled in: a saved item's name, or the owner's words.
  name: string | null;
  // The words the model says the owner used for the item.
  spokenName: string | null;
  unit: string | null;
  transcript: string;
  savedNames: string[];
  // The items already in the open draft, when the owner corrects one.
  openNames: string[];
};

// fittingNames is filled when the words fit several saved items ("nasi") and
// are none of them exactly, so the owner is asked which one.
type ResolvedItem = { name: string | null; fittingNames: string[] };

// The model matches misheard names to the store's items ("akua" is Aqua), but
// it also turns an item that is not saved into one that looks like it: "nasi
// uduk" into Nasi Goreng, with Nasi Goreng's price. So code compares the owner's
// own words with the saved name and keeps the words when they differ.
export function resolveItemName(item: SpokenItem): ResolvedItem {
  const { unit, transcript, savedNames, openNames } = item;
  const spokenName = item.spokenName === null ? "" : normaliseName(item.spokenName);
  if (spokenName === "" || !normaliseName(transcript).includes(spokenName)) {
    return { name: item.name, fittingNames: [] };
  }
  // For an item that is not saved, the model often gives only the spoken words.
  const name = item.name ?? spokenName;
  const isSpokenItem = (savedName: string): boolean => isSameItem({ spokenName, savedName: normaliseName(savedName), unit });
  const isNamed = (names: string[]): boolean => names.some((each) => normaliseName(each) === normaliseName(name));
  // "kopinya jadi 3" is about the Kopi Susu in the draft, also when Kopi is saved.
  if (isNamed(openNames) && isSpokenItem(name)) {
    return { name, fittingNames: [] };
  }
  const exactSavedName = savedNames.find((saved) => normaliseName(saved) === spokenName);
  if (exactSavedName !== undefined) {
    return { name: exactSavedName, fittingNames: [] };
  }
  const fittingNames = savedNames.filter(
    (saved, index) => isSpokenItem(saved) && savedNames.findIndex((other) => normaliseName(other) === normaliseName(saved)) === index,
  );
  if (fittingNames.length > 1) {
    return { name: spokenName, fittingNames };
  }
  return { name: !isNamed(savedNames) || isSpokenItem(name) ? name : spokenName, fittingNames: [] };
}

// Every word said must be in the saved name, so "nasi" is still Nasi Goreng.
// The unit in "aqua botol" is not part of the name.
function isSameItem(options: { spokenName: string; savedName: string; unit: string | null }): boolean {
  const { spokenName, savedName, unit } = options;
  const savedWords = savedName.split(" ");
  const spokenWords = spokenName
    .split(" ")
    .map((word) => word.replace(/(?<=..)nya$/, ""))
    .filter((word) => word !== unit?.toLowerCase() || savedWords.includes(word));
  const hasEveryWord = spokenWords.every((word) => savedWords.some((savedWord) => isCloseWord(word, savedWord)));
  return hasEveryWord || isCloseWord(spokenWords.join(""), savedWords.join(""));
}

// Speech-to-text spells a word a letter or two off: "akua", "indomi".
function isCloseWord(spoken: string, saved: string): boolean {
  const length = Math.max(spoken.length, saved.length);
  const allowedEdits = length <= 2 ? 0 : length <= 6 ? 1 : 2;
  return countEdits(spoken, saved) <= allowedEdits;
}

function countEdits(from: string, to: string): number {
  let previousRow = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let i = 1; i <= from.length; i++) {
    const row = [i];
    for (let j = 1; j <= to.length; j++) {
      const replaced = previousRow[j - 1]! + (from[i - 1] === to[j - 1] ? 0 : 1);
      row.push(Math.min(replaced, previousRow[j]! + 1, row[j - 1]! + 1));
    }
    previousRow = row;
  }
  return previousRow[to.length]!;
}
