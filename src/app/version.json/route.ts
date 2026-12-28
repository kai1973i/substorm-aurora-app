import { APP_BUILD, APP_BUILD_TIME, APP_VERSION } from "@/lib/app-version";
import { appChangeNotesForVersion, appChangesForVersion } from "@/lib/changelog";

export const dynamic = "force-static";

/** Static deployment fingerprint used by the installed PWA to detect a newer build. */
export function GET() {
  const changes = appChangesForVersion(APP_VERSION);
  const notes = appChangeNotesForVersion(APP_VERSION);
  return Response.json({
    version: APP_VERSION,
    build: APP_BUILD,
    builtAt: APP_BUILD_TIME,
    ...(changes ? { changes } : {}),
    ...(notes ? { notes } : {}),
  });
}
