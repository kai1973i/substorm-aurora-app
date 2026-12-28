export type StormConnection = "online" | "offline" | "reconnected";

export function updateStormConnection(
  current: StormConnection,
  online: boolean,
): StormConnection {
  if (!online) return "offline";
  return current === "offline" ? "reconnected" : current;
}
