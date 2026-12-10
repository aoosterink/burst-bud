export interface Catalogue {
  events: string[];
  props: string[];
  actions: string[];
  places: string[];
  inputs: string[];
  seekMethods: string[];
  visitEnd: string[];
}

export function parseCatalogue(markdown: string): Catalogue;
