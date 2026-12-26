declare module "css-tree" {
  export interface CssNode {
    type: string;
    prelude?: CssNode;
    block?: CssNode & {
      children: {
        forEach(fn: (node: CssNode) => void): void;
      };
    };
    name?: string;
    property?: string;
    value?: CssNode;
    children?: {
      forEach(fn: (node: CssNode) => void): void;
    };
  }

  export type Rule = CssNode;

  export function parse(
    css: string,
    options?: {
      parseAtrulePrelude?: boolean;
      parseRulePrelude?: boolean;
      parseValue?: boolean;
      onParseError?: (error: Error) => void;
    },
  ): CssNode;

  export function generate(node: CssNode): string;

  export function walk(
    node: CssNode,
    options: {
      visit?: string;
      enter?: (node: CssNode) => void;
      leave?: (node: CssNode) => void;
    },
  ): void;
}
