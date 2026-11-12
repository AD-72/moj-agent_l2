// Czas zadania do pokazania pod odpowiedzią, np. 4,2 s (przecinek jak w polskim zapisie).
export function formatSeconds(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  return `${seconds.toFixed(1).replace(".", ",")} s`;
}
