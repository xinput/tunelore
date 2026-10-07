/** rsbuild and Vite inline `?inline` assets as a data URI string. */
declare module "*?inline" {
  const dataUri: string;
  export default dataUri;
}
