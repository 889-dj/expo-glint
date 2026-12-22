import { Children, cloneElement, createContext, isValidElement, useContext, type ReactElement, type ReactNode } from "react";

/**
 * Walks a React element tree and merges `props` into every element whose type is `target`.
 * Used by the docs site: its Customize panel posts prop values to the embedded demo, which
 * re-renders the same demo with those props applied (state inside the component is kept).
 */
export function applyProps(node: ReactNode, target: unknown, props: Record<string, unknown>): ReactNode {
  if (!target || !Object.keys(props).length) return node;
  const walk = (n: ReactNode): ReactNode => {
    if (!isValidElement(n)) return n;
    const el = n as ReactElement<{ children?: ReactNode }>;
    if (el.type === target) return cloneElement(el, props);
    // The variant picker keeps each version in an `items` list instead of as children.
    const items = (el.props as { items?: unknown }).items;
    if (Array.isArray(items) && items.every((i) => i && typeof i === "object" && "node" in i)) {
      const next = (items as { label: string; node: ReactNode }[]).map((i) => ({ ...i, node: walk(i.node) }));
      return cloneElement(el, { items: next } as never);
    }
    const kids = el.props.children;
    if (kids === undefined || kids === null || typeof kids === "function") return el;
    const mapped = Children.map(kids, walk);
    return cloneElement(el, undefined, ...(mapped ?? []));
  };
  return walk(node);
}

/**
 * For demos that render the component inside a local helper (so the tree walk can't reach it):
 * the helper calls `useOverride("<variant id>")` and spreads the result onto the component.
 */
export const OverrideContext = createContext<{ target?: string; props: Record<string, unknown> }>({ props: {} });
export function useOverride(key: string): Record<string, unknown> {
  const o = useContext(OverrideContext);
  return o.target === key ? o.props : {};
}
