"use client";

import { useEffect, useState } from "react";
import { updateStormConnection, type StormConnection } from "@/lib/storm-connection";

export default function StormConnectionNotice() {
  const [connection, setConnection] = useState<StormConnection>("online");

  useEffect(() => {
    const update = () => {
      setConnection((current) => updateStormConnection(current, navigator.onLine));
    };
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    update();
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={connection !== "online" ? "offline-status-sticky storm-connection-status" : undefined}
    >
      {connection === "offline" ? (
        <div className="offline-status">
          <strong>Offline – keine Verbindung.</strong> Angezeigte Archivdaten werden nicht
          aktualisiert; andere Seiten sind möglicherweise nicht erreichbar.
        </div>
      ) : connection === "reconnected" ? (
        <div className="offline-status">
          Der Browser meldet wieder eine Verbindung. Internetzugang ist damit nicht bestätigt;
          die angezeigten Archivdaten wurden dadurch nicht aktualisiert.
        </div>
      ) : null}
    </div>
  );
}
