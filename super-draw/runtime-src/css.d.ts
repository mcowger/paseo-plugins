/** esbuild loads CSS as text in the runtime bundle. */
declare module "*.css" {
  const text: string;
  export default text;
}

/** No @types/react-dom dependency is installed; only the client entry point is used. */
declare module "react-dom/client" {
  import type { ReactNode } from "react";
  export function createRoot(container: Element | DocumentFragment): {
    render(children: ReactNode): void;
  };
}
