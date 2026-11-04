/// <reference types="vite/client" />

/** `true` only in the IIFE build (widget.js); see vite.config.ts. Undefined outside Vite. */
declare const __BUGPIN_IIFE__: boolean | undefined;

declare module '*.css?inline' {
  const content: string;
  export default content;
}
