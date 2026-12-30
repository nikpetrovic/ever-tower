/** Names from many countries, all easy to read and to say. */
const split = (names: string): string[] => names.trim().split(/\s+/)
export const MEN = split(`
  Aaron Adam Adrian Albert Alan Andre Anton Arthur Bruno Carl Carlos Caspar Cedric Conrad Damian Daniel Dario Diego Dominic Edgar
  Elias Emil Enzo Erik Fabian Felix Filip Frank Gabriel George Gregor Gustav Henry Hector Igor Ivan Jacob Jan Jasper Joel
  Jonas Julian Kai Karim Kilian Lars Lorenzo Louis Lucas Luka Magnus Marco Marcel Martin Mateo Matthias Milan Miles Nathan Nico
  Nils Noah Oliver Omar Oscar Otto Pablo Patrick Paul Pavel Peter Philip Rafael Raul Rene Ruben Samir Sebastian Simon Stefan
  Tariq Theo Thomas Tobias Valentin Victor Vincent Viktor Walter Yannick Yusuf Zoran`)
export const WOMEN = split(`
  Ada Adele Agnes Alba Alice Alina Amelia Amira Andrea Angela Astrid Aurora Bianca Camille Carla Carmen Cecilia Celine Charlotte Chloe
  Daria Diana Dora Elena Elisa Ella Elsa Emilia Erika Esther Eva Fiona Flora Frida Gloria Greta Hannah Heidi Helena Ida
  Ines Irena Iris Isabel Ivana Jana Jasmin Johanna Judith Karla Katarina Lara Layla Lea Lena Lidia Lily Linda Livia Lola
  Louise Luisa Maja Mara Margot Maria Marta Mila Milena Miriam Nadia Naomi Natalia Nina Olga Olivia Paula Petra Rita Rosa
  Ruth Sandra Sara Selma Silvia Sonia Stella Tamara Tara Teresa Valentina Vera Victoria Yara Zoe`)

/** The same text always gives the same number (FNV-1a). */
function numberOf(text: string): number {
  let n = 0x811c9dc5
  for (const c of text) n = Math.imul(n ^ c.codePointAt(0)!, 0x01000193)
  // Without this, similar texts would stay close to each other.
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b)
  return (n ^ (n >>> 13)) >>> 0
}
/** An order that looks random, but is always the same for the same seed. */
export const mixed = <T>(list: readonly T[], seed: string, textOf: (x: T) => string): T[] =>
  list.map((x) => ({ x, n: numberOf(`${seed} ${textOf(x)}`) })).toSorted((a, b) => a.n - b.n).map(({ x }) => x)
